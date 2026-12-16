import { describe, expect, it, vi } from 'vitest'
import {
  GuestLeaseSession,
  canUseDesktopBridge,
  storageAccountFor,
  type DesktopBrowserReservationLike,
} from '../../src/client/guest-lease'

interface Deferred<T> {
  promise: Promise<T>
  resolve(value: T): void
  reject(reason: unknown): void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function fakeBridge(acquisition: Promise<DesktopBrowserReservationLike>) {
  let listener: ((url: string) => void) | undefined
  const unsubscribe = vi.fn()
  const acquire = vi.fn(() => acquisition)
  const release = vi.fn(async (_lease: string) => {})
  const onOpenRequested = vi.fn((_lease: string, next: (url: string) => void) => {
    listener = next
    return unsubscribe
  })
  return {
    bridge: { acquire, release, onOpenRequested },
    acquire,
    release,
    onOpenRequested,
    unsubscribe,
    listener: () => listener,
  }
}

describe('canUseDesktopBridge', () => {
  const bridge = {
    acquire: async () => ({ lease: 'l', partition: 'p' }),
    release: async () => {},
    onOpenRequested: () => () => {},
  }

  it('requires protocol version 1 and all three bridge functions', () => {
    expect(canUseDesktopBridge({ dshDesktop: { protocolVersion: 1, browser: bridge } })).toBe(true)
    expect(canUseDesktopBridge({ dshDesktop: { protocolVersion: 2, browser: bridge } })).toBe(false)
    expect(canUseDesktopBridge({ dshDesktop: { protocolVersion: 1 } })).toBe(false)
    expect(canUseDesktopBridge({ dshDesktop: { protocolVersion: 1, browser: { ...bridge, release: undefined } } })).toBe(false)
    expect(canUseDesktopBridge(undefined)).toBe(false)
    expect(canUseDesktopBridge({})).toBe(false)
  })
})

describe('storageAccountFor', () => {
  it('uses the workspace cwd when ready and falls back to the session account', () => {
    const snapshot = { phase: 'ready', items: [{ path: '/work/app', sessionIds: ['s-1'] }] }
    expect(storageAccountFor(snapshot, 's-1')).toBe('dsh-browser-annotator:cwd:/work/app')
    expect(storageAccountFor(snapshot, 's-2')).toBe('dsh-browser-annotator:session:s-2')
    expect(storageAccountFor({ phase: 'loading', items: [] }, 's-1')).toBeUndefined()
    expect(storageAccountFor(undefined, 's-1')).toBeUndefined()
  })
})

describe('GuestLeaseSession', () => {
  it('acquires once, subscribes after acquisition, forwards opens, and releases once', async () => {
    const acquisition = deferred<DesktopBrowserReservationLike>()
    const fake = fakeBridge(acquisition.promise)
    const onOpen = vi.fn()
    const session = new GuestLeaseSession(fake.bridge, 'dsh-browser-annotator:session:s-1', onOpen)

    const started = session.start()
    expect(fake.acquire).toHaveBeenCalledTimes(1)
    expect(fake.acquire).toHaveBeenCalledWith('dsh-browser-annotator:session:s-1')
    expect(fake.onOpenRequested).not.toHaveBeenCalled()

    acquisition.resolve({ lease: 'lease-1', partition: 'persist:annotator' })
    await expect(started).resolves.toEqual({ lease: 'lease-1', partition: 'persist:annotator' })
    expect(fake.onOpenRequested).toHaveBeenCalledWith('lease-1', expect.any(Function))

    fake.listener()!('https://shop.example/new')
    expect(onOpen).toHaveBeenCalledWith('https://shop.example/new')

    await session.dispose()
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1)
    expect(fake.release).toHaveBeenCalledTimes(1)
    expect(fake.release).toHaveBeenCalledWith('lease-1')

    await expect(session.dispose()).resolves.toBeUndefined()
    expect(fake.release).toHaveBeenCalledTimes(1)
  })

  it('releases once when disposal happens while acquisition is pending', async () => {
    const acquisition = deferred<DesktopBrowserReservationLike>()
    const fake = fakeBridge(acquisition.promise)
    const session = new GuestLeaseSession(fake.bridge, 'dsh-browser-annotator:session:s-2', vi.fn())

    const started = session.start()
    const disposed = session.dispose()
    expect(fake.release).not.toHaveBeenCalled()
    expect(fake.onOpenRequested).not.toHaveBeenCalled()

    acquisition.resolve({ lease: 'lease-2', partition: 'persist:other' })
    await disposed
    await expect(started).resolves.toEqual({ lease: 'lease-2', partition: 'persist:other' })
    expect(fake.release).toHaveBeenCalledTimes(1)
    expect(fake.onOpenRequested).not.toHaveBeenCalled()
    expect(fake.unsubscribe).not.toHaveBeenCalled()

    await expect(session.dispose()).resolves.toBeUndefined()
    expect(fake.release).toHaveBeenCalledTimes(1)
  })

  it('does not acquire twice when start is called twice', async () => {
    const acquisition = deferred<DesktopBrowserReservationLike>()
    const fake = fakeBridge(acquisition.promise)
    const session = new GuestLeaseSession(fake.bridge, 'dsh-browser-annotator:session:s-3', vi.fn())

    const first = session.start()
    const second = session.start()
    acquisition.resolve({ lease: 'lease-3', partition: 'persist:third' })
    await expect(first).resolves.toEqual({ lease: 'lease-3', partition: 'persist:third' })
    await expect(second).resolves.toEqual({ lease: 'lease-3', partition: 'persist:third' })
    expect(fake.acquire).toHaveBeenCalledTimes(1)
    expect(fake.onOpenRequested).toHaveBeenCalledTimes(1)
    await session.dispose()
  })
})
