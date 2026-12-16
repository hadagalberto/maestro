import { expect, test, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { useFiles } from '../store/filesStore'
import { SearchPanel } from './SearchPanel'

test('shows a search failure and lets the user correct the expression', async ({ onTestFinished }) => {
  const initial = useFiles.getInitialState()
  onTestFinished(() => { useFiles.setState(initial); vi.unstubAllGlobals() })
  useFiles.setState(initial)
  const invoke = vi.fn()
    .mockRejectedValueOnce(new Error("Error invoking remote method 'files:search': Expressão regular inválida."))
    .mockResolvedValueOnce([{ path: 'fixture.txt', matches: [{ line: 1, text: 'valid text' }] }])
  vi.stubGlobal('term', { invoke })
  const screen = await render(<SearchPanel onClose={() => {}} />)
  const query = screen.getByRole('textbox')
  await screen.getByTitle('regex').click()
  await query.fill('(')
  await screen.getByRole('button', { name: 'buscar' }).click()
  await expect.element(screen.getByRole('alert')).toHaveTextContent(/^Expressão regular inválida\.$/)
  await expect.element(screen.getByText('sem resultados')).not.toBeInTheDocument()

  await query.fill('^valid')
  await userEvent.keyboard('{Enter}')
  await expect.element(screen.getByText('valid text')).toBeInTheDocument()
  await expect.element(screen.getByRole('alert')).not.toBeInTheDocument()
  expect(invoke).toHaveBeenLastCalledWith('files:search', {
    query: '^valid', opts: { regex: true, caseSensitive: false, wholeWord: false },
  })
})
