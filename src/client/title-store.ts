import { LIMITS } from '../shared/contract'
import { redactSecrets } from '../shared/redact'

type Listener = () => void

const titles = new Map<string, string>()
const listeners = new Set<Listener>()

function keyFor(sessionId: string, tabId: string): string {
  return `${sessionId}:${tabId}`
}

function notify(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener()
    } catch {
      // A stale subscriber must not break the store.
    }
  }
}

export function getTitle(sessionId: string, tabId: string): string | undefined {
  return titles.get(keyFor(sessionId, tabId))
}

export function setTitle(sessionId: string, tabId: string, title: string): void {
  const next = redactSecrets(title).slice(0, LIMITS.maxPageTitleLength)
  const key = keyFor(sessionId, tabId)
  if (titles.get(key) === next) return
  titles.set(key, next)
  notify()
}

export function removeTitle(sessionId: string, tabId: string): void {
  if (titles.delete(keyFor(sessionId, tabId))) notify()
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
