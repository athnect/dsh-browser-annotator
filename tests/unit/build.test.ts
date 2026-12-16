import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { beforeAll, describe, expect, it } from 'vitest'

beforeAll(() => {
  execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' })
})

describe('public package metadata', () => {
  it('has the public package metadata and no install scripts', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
    expect(pkg.name).toBe('dsh-browser-annotator')
    expect(pkg.license).toBe('MIT')
    expect(pkg.repository.url).toContain('github.com/athnect/dsh-browser-annotator')
    expect(pkg.dependencies ?? {}).toEqual({})
    expect(pkg.dsh.bundle.patch).toBe('./cordis.patch.yml')
    expect(pkg.dsh.client.platform).toBe('web')
    for (const name of ['preinstall', 'install', 'postinstall', 'prepare']) {
      expect(pkg.scripts?.[name]).toBeUndefined()
    }
  })
})

describe('DSH client loader wrapper', () => {
  it('loads the built client factory through the DSH module loader', () => {
    let loaded: { id: string; factory: (require: (id: string) => unknown) => any } | undefined
    const window = { __ModuleLoader__: { load(entry: typeof loaded) { loaded = entry } } }
    runInNewContext(readFileSync('lib/client.js', 'utf8'), { window })
    const plugin = loaded!.factory((id) => {
      if (id === 'react') return new Proxy({}, { get: () => () => null })
      throw new Error(`unexpected require ${id}`)
    })
    expect(loaded!.id).toBe('dsh-browser-annotator')
    expect(plugin.inject).toContain('slots')
    expect(plugin.inject).toContain('locale')
    expect(typeof plugin.apply).toBe('function')
  })
})
