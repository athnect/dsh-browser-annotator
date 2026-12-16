import { LIMITS } from '../shared/contract'
import { redactSecrets } from '../shared/redact'
import { normalizeHttpUrl } from '../shared/url'

export interface BrowserCheckpoint {
  url: string
  title: string
}

export interface CheckpointStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const PREFIX = 'dsh-browser-annotator.checkpoint.v1:'

export function checkpointKey(sessionId: string, tabId: string): string {
  return `${PREFIX}${encodeURIComponent(sessionId)}:${encodeURIComponent(tabId)}`
}

export function readCheckpoint(
  storage: CheckpointStorage | undefined,
  sessionId: string,
  tabId: string,
): BrowserCheckpoint | undefined {
  if (storage === undefined) return undefined
  try {
    const raw = storage.getItem(checkpointKey(sessionId, tabId))
    if (raw === null) return undefined
    const value = JSON.parse(raw) as unknown
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
    const candidate = value as { url?: unknown; title?: unknown }
    if (typeof candidate.url !== 'string' || candidate.url.length > LIMITS.maxUrlLength) return undefined
    const url = normalizeHttpUrl(candidate.url)
    if (!url.ok) return undefined
    const title =
      typeof candidate.title === 'string'
        ? redactSecrets(candidate.title).slice(0, LIMITS.maxPageTitleLength)
        : ''
    return { url: url.url, title }
  } catch {
    return undefined
  }
}

export function writeCheckpoint(
  storage: CheckpointStorage | undefined,
  sessionId: string,
  tabId: string,
  checkpoint: BrowserCheckpoint,
): void {
  if (storage === undefined) return
  if (checkpoint.url.length > LIMITS.maxUrlLength) return
  const url = normalizeHttpUrl(checkpoint.url)
  if (!url.ok) return
  const title = redactSecrets(checkpoint.title).slice(0, LIMITS.maxPageTitleLength)
  try {
    storage.setItem(checkpointKey(sessionId, tabId), JSON.stringify({ url: url.url, title }))
  } catch {
    // Local storage can be unavailable or full; restore is best-effort.
  }
}

export function removeCheckpoint(
  storage: CheckpointStorage | undefined,
  sessionId: string,
  tabId: string,
): void {
  if (storage === undefined) return
  try {
    storage.removeItem(checkpointKey(sessionId, tabId))
  } catch {
    // Ignore storage failures.
  }
}
