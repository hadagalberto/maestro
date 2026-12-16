// F8 §4.6 — isola o node-cron atrás de uma interface trocável e testável (troca por
// `croner` é 1 arquivo). node-cron 4.x é dual CJS/ESM (main: ./dist/node-cron.cjs) —
// externalize normal no build CJS do main, mesmo tratamento do @modelcontextprotocol/sdk.
import * as cron from 'node-cron'

export interface CronHandle { stop(): void }

export interface CronDriver {
  validate(expr: string): boolean
  schedule(expr: string, fn: () => void): CronHandle
}

export class NodeCronDriver implements CronDriver {
  // v1: sub-minuto proibido — node-cron aceita 6 campos (segundos); rejeitamos para não
  // gerar spam de missões / churn de escrita no electron-store (apêndice §F8).
  validate(expr: string): boolean {
    return cron.validate(expr) && expr.trim().split(/\s+/).length === 5
  }

  schedule(expr: string, fn: () => void): CronHandle {
    const t = cron.schedule(expr, fn)
    return { stop: () => t.destroy() }
  }
}
