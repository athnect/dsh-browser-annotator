import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { containsCjk, forbiddenRuntimeApi, validatePackage } from '../../scripts/guards-lib.mjs'

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Record<string, unknown>

describe('repository guards', () => {
  it('detects CJK code points', () => {
    expect(containsCjk('plain English text')).toBe(false)
    expect(containsCjk('text with one \u4e2d character')).toBe(true)
    expect(containsCjk('text with one \u3042 character')).toBe(true)
  })

  it('flags runtime network APIs', () => {
    expect(forbiddenRuntimeApi('const response = await fetch(url)')).toBeTruthy()
    expect(forbiddenRuntimeApi('const socket = new WebSocket(url)')).toBeTruthy()
    expect(forbiddenRuntimeApi('const xhr = new XMLHttpRequest()')).toBeTruthy()
    expect(forbiddenRuntimeApi('const url = new URL(location.href)')).toBeNull()
    expect(forbiddenRuntimeApi('const text = "plain data"')).toBeNull()
  })

  it('accepts the real package manifest', () => {
    expect(validatePackage(manifest)).toEqual([])
  })

  it('rejects install lifecycle scripts and runtime dependencies', () => {
    const withPostinstall = JSON.parse(JSON.stringify(manifest)) as {
      scripts: Record<string, string>
    }
    withPostinstall.scripts.postinstall = 'node install.mjs'
    expect(validatePackage(withPostinstall).join('\n')).toContain('postinstall')

    const withDependency = JSON.parse(JSON.stringify(manifest)) as {
      dependencies: Record<string, string>
    }
    withDependency.dependencies = { 'left-pad': '1.3.0' }
    expect(validatePackage(withDependency).join('\n')).toContain('dependencies')
  })

  it('accepts the real runtime source files', () => {
    for (const file of ['src/client/delivery.ts', 'src/client/AnnotatorTab.tsx', 'src/page-agent/index.ts']) {
      expect(forbiddenRuntimeApi(readFileSync(file, 'utf8'))).toBeNull()
    }
  })
})
