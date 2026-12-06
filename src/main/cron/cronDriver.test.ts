import { expect, it, vi } from 'vitest'
import { getTasks } from 'node-cron'
import { NodeCronDriver } from './cronDriver'

it('removes an unscheduled task from node-cron’s task registry', () => {
  // node-cron's task lifecycle documents destroy() as permanent removal.
  // https://nodecron.com/task-controls.html
  const tasks = getTasks()
  const before = tasks.size
  const handle = new NodeCronDriver().schedule('0 7 * * *', vi.fn())
  expect(tasks.size).toBe(before + 1)
  try {
    handle.stop()
    expect(tasks.size).toBe(before)
  } finally {
    for (const task of tasks.values()) task.destroy()
  }
})
