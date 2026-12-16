import { describe, expect, it } from 'vitest'
import {
  checkpointKey,
  readCheckpoint,
  removeCheckpoint,
  writeCheckpoint,
  type CheckpointStorage,
} from '../../src/client/checkpoint'

function memoryStorage(): CheckpointStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
    removeItem: (key) => {
      data.delete(key)
    },
  }
}

describe('Browser address checkpoint', () => {
  it('round-trips URL and bounded title under a per-session/tab key', () => {
    const storage = memoryStorage()
    writeCheckpoint(storage, 'session-1', 'tab-1', {
      url: 'https://shop.example/cart',
      title: 'x'.repeat(500),
    })
    expect(checkpointKey('session-1', 'tab-1')).toBe(
      'dsh-browser-annotator.checkpoint.v1:session-1:tab-1',
    )
    const read = readCheckpoint(storage, 'session-1', 'tab-1')
    expect(read?.url).toBe('https://shop.example/cart')
    expect(read?.title.length).toBe(200)
    expect(readCheckpoint(storage, 'session-1', 'tab-2')).toBeUndefined()
    expect(readCheckpoint(storage, 'session-2', 'tab-1')).toBeUndefined()

    removeCheckpoint(storage, 'session-1', 'tab-1')
    expect(readCheckpoint(storage, 'session-1', 'tab-1')).toBeUndefined()
  })

  it('rejects invalid URLs and tolerates storage failures', () => {
    const storage = memoryStorage()
    writeCheckpoint(storage, 'session-1', 'tab-1', { url: 'javascript:alert(1)', title: 'Bad' })
    expect(storage.data.size).toBe(0)
    storage.setItem(checkpointKey('session-1', 'tab-2'), '{bad json')
    expect(readCheckpoint(storage, 'session-1', 'tab-2')).toBeUndefined()
    storage.setItem(checkpointKey('session-1', 'tab-3'), JSON.stringify({ url: 'file:///x', title: 'Bad' }))
    expect(readCheckpoint(storage, 'session-1', 'tab-3')).toBeUndefined()

    const broken: CheckpointStorage = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
      removeItem: () => {
        throw new Error('denied')
      },
    }
    expect(readCheckpoint(broken, 'session-1', 'tab-1')).toBeUndefined()
    expect(() => writeCheckpoint(broken, 'session-1', 'tab-1', { url: 'https://shop.example/', title: 'Shop' })).not.toThrow()
    expect(() => removeCheckpoint(broken, 'session-1', 'tab-1')).not.toThrow()
  })

  it('escapes session and tab ids in the key', () => {
    expect(checkpointKey('a:b', 'c/d')).toBe(
      'dsh-browser-annotator.checkpoint.v1:a%3Ab:c%2Fd',
    )
  })
})
