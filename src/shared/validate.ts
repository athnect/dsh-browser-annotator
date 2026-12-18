import {
  LIMITS,
  LOCATOR_KINDS,
  STYLE_ALLOWLIST,
  type ElementMetadata,
  type LocatorCandidate,
  type LocatorKind,
  type PageEvent,
  type PageInfo,
  type RawSelection,
  type Rect,
  type RegionMetadata,
  type Viewport,
} from './contract'
import { normalizeHttpUrl } from './url'

type UnknownRecord = Record<string, unknown>

interface Shape {
  required: readonly string[]
  optional?: readonly string[]
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasShape(value: unknown, shape: Shape): value is UnknownRecord {
  if (!isRecord(value)) return false
  const allowed = new Set([...shape.required, ...(shape.optional ?? [])])
  if (!Object.keys(value).every((key) => allowed.has(key))) return false
  return shape.required.every((key) => key in value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isText(value: unknown, max: number, allowEmpty = true): value is string {
  return typeof value === 'string' && value.length <= max && (allowEmpty || value.trim() !== '')
}

function parseRect(value: unknown): Rect | null {
  if (!hasShape(value, { required: ['x', 'y', 'width', 'height'] })) return null
  const { x, y, width, height } = value
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(width) || !isFiniteNumber(height)) {
    return null
  }
  if (width < 0 || height < 0) return null
  return { x, y, width, height }
}

function parseViewport(value: unknown): Viewport | null {
  if (!hasShape(value, { required: ['width', 'height', 'dpr'] })) return null
  const { width, height, dpr } = value
  if (!isFiniteNumber(width) || !isFiniteNumber(height) || !isFiniteNumber(dpr)) return null
  if (width <= 0 || height <= 0 || dpr <= 0) return null
  return { width, height, dpr }
}

function parsePage(value: unknown): PageInfo | null {
  if (!hasShape(value, { required: ['url', 'title', 'viewport'] })) return null
  const { url, title, viewport } = value
  if (!isText(url, LIMITS.maxUrlLength, false)) return null
  if (!normalizeHttpUrl(url).ok) return null
  if (!isText(title, LIMITS.maxPageTitleLength, true)) return null
  const parsedViewport = parseViewport(viewport)
  if (parsedViewport === null) return null
  return { url, title, viewport: parsedViewport }
}

function parseLocator(value: unknown): LocatorCandidate | null {
  if (!hasShape(value, { required: ['kind', 'value', 'unique'] })) return null
  const { kind, value: selector, unique } = value
  if (typeof kind !== 'string' || !LOCATOR_KINDS.includes(kind as LocatorKind)) return null
  if (!isText(selector, LIMITS.maxLocatorValueLength, false)) return null
  if (typeof unique !== 'boolean') return null
  return { kind: kind as LocatorKind, value: selector, unique }
}

function parseStyles(value: unknown): Partial<Record<(typeof STYLE_ALLOWLIST)[number], string>> | null {
  if (!isRecord(value)) return null
  const keys = Object.keys(value)
  if (keys.length > LIMITS.maxStyleEntries) return null
  const output: Partial<Record<(typeof STYLE_ALLOWLIST)[number], string>> = {}
  for (const key of keys) {
    if (!(STYLE_ALLOWLIST as readonly string[]).includes(key)) return null
    const entry = value[key]
    if (!isText(entry, LIMITS.maxStyleValueLength, true)) return null
    output[key as (typeof STYLE_ALLOWLIST)[number]] = entry
  }
  return output
}

function parseStringArray(value: unknown, maxItems: number, maxLength: number): string[] | null {
  if (!Array.isArray(value) || value.length > maxItems) return null
  if (!value.every((entry) => isText(entry, maxLength, true))) return null
  return [...value]
}

function parseElement(value: unknown): ElementMetadata | null {
  if (
    !hasShape(value, {
      required: ['tag', 'locators'],
      optional: ['id', 'classes', 'role', 'name', 'text', 'domExcerpt', 'styles', 'shadowPath'],
    })
  ) {
    return null
  }
  const { tag, id, classes, role, name, text, domExcerpt, styles, locators, shadowPath } = value
  if (!isText(tag, LIMITS.maxTagLength, false)) return null
  if (!Array.isArray(locators) || locators.length === 0 || locators.length > LIMITS.maxLocators) return null
  const parsedLocators: LocatorCandidate[] = []
  for (const locator of locators) {
    const parsed = parseLocator(locator)
    if (parsed === null) return null
    parsedLocators.push(parsed)
  }
  const output: ElementMetadata = { tag, locators: parsedLocators }
  if (id !== undefined) {
    if (!isText(id, LIMITS.maxIdLength, true)) return null
    output.id = id
  }
  if (classes !== undefined) {
    const parsedClasses = parseStringArray(classes, LIMITS.maxClasses, LIMITS.maxClassNameLength)
    if (parsedClasses === null) return null
    output.classes = parsedClasses
  }
  if (role !== undefined) {
    if (!isText(role, LIMITS.maxRoleLength, true)) return null
    output.role = role
  }
  if (name !== undefined) {
    if (!isText(name, LIMITS.maxTextLength, true)) return null
    output.name = name
  }
  if (text !== undefined) {
    if (!isText(text, LIMITS.maxTextLength, true)) return null
    output.text = text
  }
  if (domExcerpt !== undefined) {
    if (!isText(domExcerpt, LIMITS.maxDomLength, true)) return null
    output.domExcerpt = domExcerpt
  }
  if (styles !== undefined) {
    const parsedStyles = parseStyles(styles)
    if (parsedStyles === null) return null
    output.styles = parsedStyles
  }
  if (shadowPath !== undefined) {
    const parsedPath = parseStringArray(shadowPath, LIMITS.maxShadowPathLength, LIMITS.maxShadowPathEntryLength)
    if (parsedPath === null) return null
    output.shadowPath = parsedPath
  }
  return output
}

function parseRegion(value: unknown): RegionMetadata | null {
  if (!hasShape(value, { required: [], optional: ['text'] })) return null
  const { text } = value
  if (text !== undefined) {
    if (!isText(text, LIMITS.maxRegionTextLength, true)) return null
    return { text }
  }
  return {}
}

export function parseRawSelection(value: unknown): RawSelection | null {
  if (
    !hasShape(value, {
      required: ['scope', 'rect', 'documentRect', 'page', 'label'],
      optional: ['element', 'region'],
    })
  ) {
    return null
  }
  const { scope, rect, documentRect, page, element, region, label } = value
  if (scope !== 'element' && scope !== 'region') return null
  if (!isText(label, LIMITS.maxLabelLength, false)) return null
  const parsedRect = parseRect(rect)
  const parsedDocumentRect = parseRect(documentRect)
  const parsedPage = parsePage(page)
  if (parsedRect === null || parsedDocumentRect === null || parsedPage === null) return null

  const output: RawSelection = {
    scope,
    rect: parsedRect,
    documentRect: parsedDocumentRect,
    page: parsedPage,
    label,
  }

  if (scope === 'element') {
    if (element === undefined || region !== undefined) return null
    const parsedElement = parseElement(element)
    if (parsedElement === null) return null
    output.element = parsedElement
  } else {
    if (region === undefined || element !== undefined) return null
    const parsedRegion = parseRegion(region)
    if (parsedRegion === null) return null
    output.region = parsedRegion
  }
  return output
}

function parsePageEvent(value: unknown): PageEvent | null {
  if (!isRecord(value)) return null
  if (value.v !== 1) return null

  if (value.type === 'ready' || value.type === 'cancel') {
    if (!hasShape(value, { required: ['v', 'type'] })) return null
    return value.type === 'ready' ? { v: 1, type: 'ready' } : { v: 1, type: 'cancel' }
  }

  if (value.type === 'error') {
    if (!hasShape(value, { required: ['v', 'type', 'message'] })) return null
    if (!isText(value.message, LIMITS.maxErrorLength, false)) return null
    return { v: 1, type: 'error', message: value.message }
  }

  if (value.type === 'visual') {
    if (!hasShape(value, { required: ['v', 'type', 'count'] })) return null
    if (
      typeof value.count !== 'number' ||
      !Number.isInteger(value.count) ||
      value.count < 0 ||
      value.count > LIMITS.maxVisualMarks
    ) {
      return null
    }
    return { v: 1, type: 'visual', count: value.count }
  }

  if (value.type === 'comment') {
    if (!hasShape(value, { required: ['v', 'type', 'order', 'comment'] })) return null
    if (typeof value.order !== 'number' || !Number.isInteger(value.order) || value.order < 0) return null
    if (!isText(value.comment, LIMITS.maxCommentLength, true)) return null
    return { v: 1, type: 'comment', order: value.order, comment: value.comment }
  }

  if (value.type === 'pick') {
    if (!hasShape(value, { required: ['v', 'type', 'selection'] })) return null
    const parsed = parseRawSelection(value.selection)
    if (parsed === null) return null
    return { v: 1, type: 'pick', selection: parsed }
  }

  return null
}

export function parseAgentDrain(raw: unknown): { events: PageEvent[]; dropped: number } {
  if (typeof raw !== 'string') return { events: [], dropped: 1 }
  if (raw.length > LIMITS.maxDrainLength) return { events: [], dropped: 1 }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { events: [], dropped: 1 }
  }
  if (!Array.isArray(parsed)) return { events: [], dropped: 1 }

  const events: PageEvent[] = []
  const limit = Math.min(parsed.length, LIMITS.maxQueuedEvents)
  let dropped = parsed.length - limit
  for (let index = 0; index < limit; index += 1) {
    const event = parsePageEvent(parsed[index])
    if (event === null) dropped += 1
    else events.push(event)
  }
  return { events, dropped }
}
