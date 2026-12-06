import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { useProject } from '../store/projectStore'
import { ProjectBar } from './ProjectBar'

test('retains the active project after a recent directory disappears and permits retry', async ({ onTestFinished }) => {
  const initial = useProject.getInitialState()
  onTestFinished(() => { useProject.setState(initial); vi.unstubAllGlobals() })
  const current = '/fixtures/current'
  const removed = '/fixtures/removed'
  const openable = '/fixtures/openable'
  const recentProjects = [current, removed, openable]
  useProject.setState({ currentProject: current, recentProjects })
  const invoke = vi.fn()
    .mockRejectedValueOnce(new Error("Error invoking remote method 'project:openPath': Error: A pasta do projeto não está acessível."))
    .mockResolvedValueOnce({ ...initial, currentProject: openable, recentProjects })
  vi.stubGlobal('term', { invoke })

  const screen = await render(<ProjectBar />)
  await screen.getByRole('button', { name: /proj.*current/ }).click()
  await screen.getByRole('button', { name: 'removed' }).click()
  await expect.element(screen.getByRole('alert')).toHaveTextContent(/^A pasta do projeto não está acessível\.$/)
  expect(useProject.getState().currentProject).toBe(current)
  await screen.getByRole('button', { name: 'openable' }).click()
  await expect.element(screen.getByRole('button', { name: /proj.*openable/ })).toBeVisible()
  await expect.element(screen.getByRole('alert')).not.toBeInTheDocument()
  expect(invoke).toHaveBeenLastCalledWith('project:openPath', { path: openable })
})
