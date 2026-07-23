import { describe, it, expect } from 'vitest'
import { effectiveRegistrySources, addRegistrySource, removeRegistrySource, toggleRegistrySource, DEFAULT_SOURCE_ID } from './registriesConfig'
import { DEFAULT_REGISTRY_URL } from './registryClient'
import type { RegistrySourceConfig } from '@shared/registries'

describe('effectiveRegistrySources — retrocompat com registryUrl singular', () => {
  it('settings sem registries e sem registryUrl → 1 fonte "default" com DEFAULT_REGISTRY_URL', () => {
    const r = effectiveRegistrySources({})
    expect(r).toEqual([{ id: DEFAULT_SOURCE_ID, name: 'Maestro (padrão)', url: DEFAULT_REGISTRY_URL, enabled: true }])
  })

  it('settings com registryUrl (fork) e sem registries → 1 fonte "default" com o fork', () => {
    const r = effectiveRegistrySources({ registryUrl: 'https://fork.example/registry' })
    expect(r).toEqual([{ id: DEFAULT_SOURCE_ID, name: 'Maestro (padrão)', url: 'https://fork.example/registry', enabled: true }])
  })

  it('registries: [] (vazio) → cai no fallback singular, não devolve lista vazia', () => {
    const r = effectiveRegistrySources({ registries: [] })
    expect(r).toHaveLength(1)
    expect(r[0]?.id).toBe(DEFAULT_SOURCE_ID)
  })

  it('registries presente e não-vazio → devolve exatamente essa lista (ignora registryUrl)', () => {
    const custom: RegistrySourceConfig[] = [{ id: 'a', name: 'A', url: 'https://a.example', enabled: true }]
    const r = effectiveRegistrySources({ registries: custom, registryUrl: 'https://fork.example' })
    expect(r).toBe(custom)
  })
})

describe('addRegistrySource', () => {
  it('adiciona com id derivado (slug) do nome', () => {
    const r = addRegistrySource([], { name: 'Meu Fork!', url: 'https://fork.example' })
    expect(r).toEqual([{ id: 'meu-fork', name: 'Meu Fork!', url: 'https://fork.example', enabled: true }])
  })

  it('remove trailing slash da url (RegistryClient monta ${base}/index.json)', () => {
    const r = addRegistrySource([], { name: 'A', url: 'https://a.example/' })
    expect(r[0]?.url).toBe('https://a.example')
  })

  it('dedup de id: 2ª fonte com nome que gera o mesmo slug ganha sufixo -2', () => {
    const first = addRegistrySource([], { name: 'A', url: 'https://a.example' })
    const second = addRegistrySource(first, { name: 'A', url: 'https://a2.example' })
    expect(second.map((s) => s.id)).toEqual(['a', 'a-2'])
  })

  it('rejeita url duplicada', () => {
    const first = addRegistrySource([], { name: 'A', url: 'https://a.example' })
    expect(() => addRegistrySource(first, { name: 'B', url: 'https://a.example' })).toThrow(/já existe/)
  })

  it('rejeita url com protocolo não suportado', () => {
    expect(() => addRegistrySource([], { name: 'A', url: 'ftp://a.example' })).toThrow(/http|file/)
  })

  it('rejeita url ilegível', () => {
    expect(() => addRegistrySource([], { name: 'A', url: 'não é url' })).toThrow(/inválida/)
  })

  it('aceita file:// (teste local do maestro-registry)', () => {
    const r = addRegistrySource([], { name: 'Local', url: 'file:///E:/source/source/repos/maestro-registry' })
    expect(r[0]?.url).toBe('file:///E:/source/source/repos/maestro-registry')
  })

  it('rejeita nome vazio', () => {
    expect(() => addRegistrySource([], { name: '  ', url: 'https://a.example' })).toThrow(/nome/)
  })
})

describe('removeRegistrySource', () => {
  const two: RegistrySourceConfig[] = [
    { id: 'default', name: 'Maestro', url: 'https://d.example', enabled: true },
    { id: 'user-1', name: 'Fork', url: 'https://u.example', enabled: true },
  ]

  it('remove por id quando resta ao menos 1 fonte habilitada', () => {
    const r = removeRegistrySource(two, 'user-1')
    expect(r.map((s) => s.id)).toEqual(['default'])
  })

  it('bloqueia remover a última fonte HABILITADA restante', () => {
    const onlyOne: RegistrySourceConfig[] = [{ id: 'default', name: 'Maestro', url: 'https://d.example', enabled: true }]
    expect(() => removeRegistrySource(onlyOne, 'default')).toThrow(/ao menos 1 fonte/)
  })

  it('permite remover uma fonte já desabilitada mesmo sendo a única da lista', () => {
    const disabledOnly: RegistrySourceConfig[] = [{ id: 'default', name: 'Maestro', url: 'https://d.example', enabled: false }]
    expect(removeRegistrySource(disabledOnly, 'default')).toEqual([])
  })

  it('lança se o id não existe', () => {
    expect(() => removeRegistrySource(two, 'ghost')).toThrow(/não encontrada/)
  })
})

describe('toggleRegistrySource', () => {
  const two: RegistrySourceConfig[] = [
    { id: 'default', name: 'Maestro', url: 'https://d.example', enabled: true },
    { id: 'user-1', name: 'Fork', url: 'https://u.example', enabled: true },
  ]

  it('desabilita quando outra fonte segue habilitada', () => {
    const r = toggleRegistrySource(two, 'user-1', false)
    expect(r.find((s) => s.id === 'user-1')?.enabled).toBe(false)
    expect(r.find((s) => s.id === 'default')?.enabled).toBe(true)
  })

  it('reabilita sem restrição', () => {
    const off = toggleRegistrySource(two, 'user-1', false)
    const on = toggleRegistrySource(off, 'user-1', true)
    expect(on.find((s) => s.id === 'user-1')?.enabled).toBe(true)
  })

  it('bloqueia desabilitar a última fonte habilitada', () => {
    const onlyOneEnabled = toggleRegistrySource(two, 'user-1', false)
    expect(() => toggleRegistrySource(onlyOneEnabled, 'default', false)).toThrow(/ao menos 1 fonte/)
  })

  it('lança se o id não existe', () => {
    expect(() => toggleRegistrySource(two, 'ghost', false)).toThrow(/não encontrada/)
  })
})
