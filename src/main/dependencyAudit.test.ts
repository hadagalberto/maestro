import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const lock = JSON.parse(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8')) as {
  packages: Record<string, { version: string }>
}

function versions(name: string): number[] {
  const found = Object.entries(lock.packages).filter(([path]) => path.endsWith('/node_modules/' + name) || path === 'node_modules/' + name)
  expect(found.length).toBeGreaterThan(0)
  return found.map(([, entry]) => {
    expect(entry.version).toMatch(/^\d+\.\d+\.\d+$/)
    const [major, minor, patch] = entry.version.split('.').map(Number)
    return major * 1_000_000 + minor * 1_000 + patch
  })
}

describe('fixed dependency versions in the lockfile', () => {
  it('uses Browser Mode with the permission and mock registration fixes', () => {
    // https://github.com/advisories/GHSA-p63j-vcc4-9vmv
    // https://github.com/advisories/GHSA-82fw-gwwq-j7x9
    // https://github.com/advisories/GHSA-qxg6-89mg-rqv8
    expect(Math.min(...versions('@vitest/browser'))).toBeGreaterThanOrEqual(4_001_010)
    expect(Math.min(...versions('@vitest/mocker'))).toBeGreaterThanOrEqual(4_001_012)
  })

  it('keeps all packaging tar copies above the audited vulnerable range', () => {
    // https://github.com/advisories/GHSA-7c32-79xj-j3jp
    expect(Math.min(...versions('tar'))).toBeGreaterThanOrEqual(8_000_002)
  })

  it('keeps the packaging matcher copies outside the audited minimatch ranges', () => {
    // https://github.com/advisories/GHSA-g3hv-75wg-m249
    // https://github.com/advisories/GHSA-c859-jr93-m5j4
    const affectedMajorLines = versions('minimatch').filter((version) => version >= 7_000_000)
    expect(affectedMajorLines.length).toBeGreaterThan(0)
    expect(Math.min(...affectedMajorLines)).toBeGreaterThanOrEqual(11_000_008)
  })
})
