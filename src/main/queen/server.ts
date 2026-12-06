import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { QueenAuth } from './auth'
import { registerQueenTools, type QueenToolDeps } from './tools'

const MAX_BODY = 4 * 1024 * 1024

interface Session { transport: InstanceType<typeof StreamableHTTPServerTransport>; authorization: string | undefined }

export interface QueenHandle { url: string; token: string; port: number; close: () => Promise<void> }

export async function readBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const bytes = chunk as Buffer
    size += bytes.length
    if (size > MAX_BODY) throw new RangeError('body too large')
    chunks.push(bytes)
  }
  return size ? JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size))) : undefined
}

export async function startQueen(deps: QueenToolDeps, auth = new QueenAuth(), opts: { port?: number } = {}): Promise<QueenHandle> {
  const sessions = new Map<string, Session>()
  let port = 0

  const server = http.createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== '/mcp') { res.writeHead(404).end(); return }
      if (!auth.hostAllowed(req.headers.host, port) || !auth.originAllowed(req.headers.origin as string | undefined)) { res.writeHead(403).end(); return }
      const authorization = req.headers.authorization
      const ident = auth.resolveToken(authorization)
      if (!ident.ok) { res.writeHead(401).end(); return }

      const sid = req.headers['mcp-session-id'] as string | undefined
      const body = req.method === 'POST' ? await readBody(req) : undefined

      let transport: Session['transport']
      if (sid && sessions.has(sid)) {
        const sess = sessions.get(sid)!
        // anti-hijack: request com token de outro pane sobre a mesma mcp-session-id → 403.
        if (sess.authorization !== authorization) { res.writeHead(403).end(); return }
        transport = sess.transport
      } else if (!sid && req.method === 'POST' && (body as { method?: string } | undefined)?.method === 'initialize') {
        // toolset da sessão fixado no initialize a partir do terminalId derivado do token.
        // Pane imutável → role não muda em vida; sem re-filtragem dinâmica. A query ?tid=,
        // se presente (cliente antigo do F3), é ignorada.
        const mcp = new McpServer({ name: 'maestro-queen', version: '0.1.0' }, { capabilities: { tools: {} } })
        registerQueenTools(mcp, deps, { terminalId: ident.terminalId })
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (id) => { sessions.set(id, { transport, authorization }) },
        })
        transport.onclose = () => { if (transport.sessionId) sessions.delete(transport.sessionId) }
        await mcp.connect(transport)
        await transport.handleRequest(req, res, body)
        return
      } else {
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'No valid session' }, id: null }))
        return
      }
      await transport.handleRequest(req, res, body)
    } catch (e) {
      if (!res.headersSent) {
        if (e instanceof RangeError && e.message === 'body too large') res.writeHead(413, { connection: 'close' }).end()
        else if (e instanceof SyntaxError || (e instanceof TypeError && 'code' in e && e.code === 'ERR_ENCODING_INVALID_ENCODED_DATA')) res.writeHead(400).end()
        else res.writeHead(500).end()
      }
    }
  })

  // porta fixa (opts.port) com fallback p/ efêmera se estiver ocupada — nunca falha em subir
  const listen = (p: number) => new Promise<void>((res, rej) => {
    const onListening = () => { server.off('error', onErr); res() }
    const onErr = (e: NodeJS.ErrnoException) => { server.off('listening', onListening); rej(e) }
    server.once('error', onErr)
    server.listen(p, '127.0.0.1', onListening)
  })
  const desired = opts.port ?? 0
  try { await listen(desired) }
  catch (e) {
    if (desired !== 0 && (e as NodeJS.ErrnoException).code === 'EADDRINUSE') await listen(0)
    else throw e
  }
  port = (server.address() as import('node:net').AddressInfo).port
  const url = `http://127.0.0.1:${port}/mcp`

  return {
    url, token: auth.token, port,
    close: async () => {
      for (const s of sessions.values()) { try { await s.transport.close() } catch { /* ignore */ } }
      sessions.clear()
      await new Promise<void>((r) => server.close(() => r()))
    },
  }
}
