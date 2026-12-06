import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useFiles } from './filesStore'
import { useGit } from './gitStore'
import { useProject } from './projectStore'

const invoke = vi.fn()
const opts = { regex: false, wholeWord: false, caseSensitive: false }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

beforeEach(() => {
  vi.stubGlobal('window', { term: { invoke } })
  invoke.mockReset()
  useProject.setState({ currentProject: null })
  useProject.setState({ currentProject: '/fixture/one' })
})

describe('project file and Git panels', () => {
  it('keeps the latest search results when requests resolve in reverse order', async () => {
    const old = deferred<unknown>()
    const files = useFiles.getState()
    const latest = [{ path: 'new.txt', matches: [{ line: 2, text: 'new' }] }]
    invoke.mockReturnValueOnce(old.promise).mockResolvedValueOnce(latest)
    const first = files.search('old', opts)
    await files.search('new', opts)
    old.resolve([{ path: 'old.txt', matches: [{ line: 1, text: 'old' }] }])
    await first
    expect(useFiles.getState()).toMatchObject({ results: latest, searching: false })
  })

  it('discards files and a pending preview from a previous workspace', async () => {
    const pending = deferred<unknown>()
    const files = useFiles.getState()
    invoke.mockResolvedValueOnce(['one.txt']).mockReturnValueOnce(pending.promise)
    await files.loadFiles()
    const reading = files.openFile('one.txt')
    useProject.setState({ currentProject: '/fixture/two' })
    pending.resolve({ path: 'one.txt', content: 'workspace one', binary: false, truncated: false })
    await reading
    expect(useFiles.getState()).toMatchObject({ files: [], loaded: false, viewer: null })
  })

  it('ignores a search failure from a previous workspace after a successful search in the current one', async () => {
    const pending = deferred<unknown>()
    const files = useFiles.getState()
    const results = [{ path: 'current.txt', matches: [{ line: 1, text: 'current' }] }]
    invoke.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(results)
    const old = files.search('old', opts)
    useProject.setState({ currentProject: '/fixture/two' })
    await files.search('current', opts)
    pending.reject(new Error('old workspace is gone'))
    await old
    expect(useFiles.getState()).toMatchObject({ results, searchError: null, searching: false })
  })

  it('shows the diff for the currently selected file only', async () => {
    const previous = deferred<string>()
    const git = useGit.getState()
    invoke.mockReturnValueOnce(previous.promise).mockResolvedValueOnce('+ second')
    const reading = git.select('one.txt', false)
    await git.select('two.txt', true)
    previous.resolve('+ first')
    await reading
    expect(useGit.getState()).toMatchObject({ selected: { file: 'two.txt', staged: true }, diff: '+ second' })
    useProject.setState({ currentProject: '/fixture/two' })
    expect(useGit.getState()).toMatchObject({ selected: null, diff: '' })
  })

  it('reports a failed stage instead of refreshing away the error', async () => {
    invoke.mockResolvedValueOnce({ ok: false, message: 'fixture index locked' })
    await useGit.getState().stage('test.txt')
    expect(useGit.getState().error).toBe('fixture index locked')
    expect(invoke).toHaveBeenCalledExactlyOnceWith('git:stage', { file: 'test.txt' })
  })
})
