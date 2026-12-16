import { describe, expect, it, vi } from 'vitest'
import { getTitle, removeTitle, setTitle, subscribe } from '../../src/client/title-store'

describe('Browser title store', () => {
  it('isolates titles by session and tab and notifies subscribers', () => {
    const listener = vi.fn()
    const unsubscribe = subscribe(listener)
    setTitle('session-1', 'tab-1', 'Checkout')
    setTitle('session-1', 'tab-2', 'Cart')
    setTitle('session-2', 'tab-1', 'Other session')
    expect(getTitle('session-1', 'tab-1')).toBe('Checkout')
    expect(getTitle('session-1', 'tab-2')).toBe('Cart')
    expect(getTitle('session-2', 'tab-1')).toBe('Other session')
    expect(listener).toHaveBeenCalledTimes(3)

    setTitle('session-1', 'tab-1', 'Checkout')
    expect(listener).toHaveBeenCalledTimes(3)
    removeTitle('session-1', 'tab-1')
    expect(getTitle('session-1', 'tab-1')).toBeUndefined()
    expect(getTitle('session-1', 'tab-2')).toBe('Cart')
    expect(listener).toHaveBeenCalledTimes(4)
    unsubscribe()
    setTitle('session-1', 'tab-3', 'Done')
    expect(listener).toHaveBeenCalledTimes(4)
  })

  it('redacts secrets and bounds long titles', () => {
    setTitle('session-1', 'tab-1', `token=abc123def456${'x'.repeat(300)}`)
    const title = getTitle('session-1', 'tab-1') ?? ''
    expect(title.length).toBeLessThanOrEqual(200)
    expect(title).not.toContain('abc123def456')
    expect(title).toContain('[redacted]')
    removeTitle('session-1', 'tab-1')
  })
})
