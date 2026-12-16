import {
  LIMITS,
  STYLE_ALLOWLIST,
  type ElementMetadata,
  type Rect,
  type RegionMetadata,
  type StyleProperty,
} from '../shared/contract'
import type { SnapshotElement } from '../shared/tools'
import {
  accessibleName,
  candidateLocators,
  computedRole,
  isElementHidden,
  isStableId,
  normalizeText,
  stableClasses,
  visibleText,
} from './locator'
import { redactSecrets } from '../shared/redact'

const SKIP_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'link',
  'meta',
  'base',
  'svg',
  'canvas',
])

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

const SELF_CONTAINED_TAGS = new Set(['input', 'textarea', 'select'])

const ATTRIBUTE_ALLOWLIST = [
  'id',
  'class',
  'role',
  'aria-label',
  'aria-labelledby',
  'title',
  'name',
  'type',
  'placeholder',
  'alt',
  'for',
  'data-testid',
  'data-test',
  'data-qa',
] as const

const MAX_ATTRIBUTE_LENGTH = 160
const MAX_SERIALIZER_DEPTH = 12

interface SerializerState {
  pieces: string[]
  length: number
  limit: number
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function append(state: SerializerState, text: string): boolean {
  if (text === '' || state.length >= state.limit) return false
  const room = state.limit - state.length
  if (text.length > room) {
    state.pieces.push(text.slice(0, room))
    state.length = state.limit
    return false
  }
  state.pieces.push(text)
  state.length += text.length
  return true
}

function safeTag(element: Element): string | null {
  const tag = element.tagName.toLowerCase()
  if (!/^[a-z][a-z0-9-]*$/.test(tag)) return null
  if (SKIP_TAGS.has(tag)) return null
  if (tag === 'input' && (element.getAttribute('type') ?? '').toLowerCase() === 'hidden') return null
  return tag
}

function safeAttributeValue(name: (typeof ATTRIBUTE_ALLOWLIST)[number], element: Element): string | null {
  if (name === 'class') {
    const classes = stableClasses(element)
    return classes.length === 0 ? null : redactSecrets(classes.join(' '))
  }
  if (name === 'id') {
    const id = element.getAttribute('id')?.trim() ?? ''
    return id !== '' && isStableId(id) ? redactSecrets(id) : null
  }
  const value = element.getAttribute(name)
  if (value === null) return null
  const normalized = normalizeText(value)
  if (normalized === '') return null
  return redactSecrets(normalized).slice(0, MAX_ATTRIBUTE_LENGTH)
}

function serializeElement(element: Element, state: SerializerState, depth: number): void {
  if (state.length >= state.limit || depth > MAX_SERIALIZER_DEPTH) return
  if (isElementHidden(element)) return
  const tag = safeTag(element)
  if (tag === null) return

  let opening = `<${tag}`
  for (const attribute of ATTRIBUTE_ALLOWLIST) {
    if (!element.hasAttribute(attribute)) continue
    const value = safeAttributeValue(attribute, element)
    if (value === null) continue
    opening += ` ${attribute}="${escapeAttribute(value)}"`
  }
  opening += '>'
  if (!append(state, opening)) return

  if (SELF_CONTAINED_TAGS.has(tag)) {
    if (!VOID_TAGS.has(tag)) append(state, `</${tag}>`)
    return
  }
  if (VOID_TAGS.has(tag)) return

  for (const child of Array.from(element.childNodes)) {
    if (state.length >= state.limit) break
    if (child.nodeType === Node.TEXT_NODE) {
      const text = redactSecrets(normalizeText((child as Text).data))
      if (text !== '') append(state, escapeText(text))
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      serializeElement(child as Element, state, depth + 1)
    }
  }
  append(state, `</${tag}>`)
}

function sanitizedDomExcerpt(element: Element): string {
  const state: SerializerState = { pieces: [], length: 0, limit: LIMITS.maxDomLength }
  serializeElement(element, state, 0)
  return state.pieces.join('')
}

function computedStyles(element: Element): Partial<Record<StyleProperty, string>> | undefined {
  const computed = window.getComputedStyle(element)
  const styles: Partial<Record<StyleProperty, string>> = {}
  let count = 0
  for (const property of STYLE_ALLOWLIST) {
    if (count >= LIMITS.maxStyleEntries) break
    const value = normalizeText(computed.getPropertyValue(property))
    if (value === '') continue
    styles[property] = value.slice(0, LIMITS.maxStyleValueLength)
    count += 1
  }
  return count === 0 ? undefined : styles
}

function hostDescriptor(host: Element): string {
  const tag = host.tagName.toLowerCase()
  const id = host.getAttribute('id')?.trim() ?? ''
  if (isStableId(id)) return redactSecrets(`${tag}#${id}`)
  const classes = stableClasses(host)
  return classes.length === 0 ? tag : redactSecrets(`${tag}.${classes[0]}`)
}

function shadowPathFor(element: Element): string[] | undefined {
  const path: string[] = []
  let current: Element | null = element
  for (let depth = 0; current !== null && depth < LIMITS.maxShadowPathLength; depth += 1) {
    const root = current.getRootNode()
    if (!(root instanceof ShadowRoot)) break
    path.unshift(hostDescriptor(root.host))
    current = root.host
  }
  return path.length === 0 ? undefined : path
}

function labelFor(element: Element, name: string): string {
  const tag = element.tagName.toLowerCase()
  if (name !== '') return `${tag} "${name}"`.slice(0, LIMITS.maxLabelLength)
  const id = element.getAttribute('id')?.trim() ?? ''
  if (id !== '') return `${tag}#${id}`.slice(0, LIMITS.maxLabelLength)
  const classes = stableClasses(element)
  if (classes.length > 0) return `${tag}.${classes[0]}`.slice(0, LIMITS.maxLabelLength)
  return tag
}

export function labelForElement(element: Element): string {
  return redactSecrets(labelFor(element, accessibleName(element)))
}

function snapshotRect(element: Element): Rect {
  const rect = element.getBoundingClientRect()
  return {
    x: Number.isFinite(rect.x) ? rect.x : 0,
    y: Number.isFinite(rect.y) ? rect.y : 0,
    width: Math.max(0, Number.isFinite(rect.width) ? rect.width : 0),
    height: Math.max(0, Number.isFinite(rect.height) ? rect.height : 0),
  }
}

function elementDisabled(element: Element): boolean {
  const control = element as Element & { disabled?: unknown }
  return control.disabled === true || (element.getAttribute('aria-disabled') ?? '').toLowerCase() === 'true'
}

function safeRole(element: Element): string | undefined {
  const role = computedRole(element)
  if (role === null || role === '') return undefined
  const value = redactSecrets(role).slice(0, LIMITS.maxRoleLength)
  return value === '' ? undefined : value
}

export function snapshotElementSummary(element: Element, ref: string): SnapshotElement {
  const tag = element.tagName.toLowerCase()
  const role = safeRole(element)
  const name = redactSecrets(accessibleName(element)).slice(0, LIMITS.maxSnapshotLabelLength)
  const text = redactSecrets(visibleText(element, LIMITS.maxSnapshotLabelLength)).slice(0, LIMITS.maxSnapshotLabelLength)
  const summary: SnapshotElement = {
    ref,
    tag,
    rect: snapshotRect(element),
    disabled: elementDisabled(element),
  }
  if (role !== undefined) summary.role = role
  if (name !== '') summary.name = name
  if (text !== '') summary.text = text
  return summary
}

export function snapshotPageText(maxLength: number): string {
  if (maxLength <= 0) return ''
  const container = document.body ?? document.documentElement
  if (container === null) return ''
  return visibleText(container, maxLength)
}

export function describeElement(element: Element): { element: ElementMetadata; label: string } {
  const tag = element.tagName.toLowerCase()
  const name = accessibleName(element)
  const role = safeRole(element)
  const id = element.getAttribute('id')?.trim() ?? ''
  const classes = stableClasses(element)
  const text = visibleText(element, LIMITS.maxTextLength)
  const domExcerpt = sanitizedDomExcerpt(element)
  const styles = computedStyles(element)
  const locators = candidateLocators(element)
  const shadowPath = shadowPathFor(element)

  const metadata: ElementMetadata = { tag, locators }
  if (id !== '' && id.length <= LIMITS.maxIdLength) metadata.id = redactSecrets(id)
  if (classes.length > 0) {
    metadata.classes = classes
      .slice(0, LIMITS.maxClasses)
      .map((value) => redactSecrets(value.slice(0, LIMITS.maxClassNameLength)))
  }
  if (role !== undefined) metadata.role = role
  if (name !== '') metadata.name = name
  if (text !== '') metadata.text = text
  if (domExcerpt !== '') metadata.domExcerpt = domExcerpt
  if (styles !== undefined) metadata.styles = styles
  if (shadowPath !== undefined) metadata.shadowPath = shadowPath

  return { element: metadata, label: redactSecrets(labelFor(element, name)) }
}

function intersects(rect: DOMRect, region: Rect): boolean {
  if (rect.width <= 0 || rect.height <= 0) return false
  return (
    rect.right > region.x &&
    rect.left < region.x + region.width &&
    rect.bottom > region.y &&
    rect.top < region.y + region.height
  )
}

const REGION_SKIP_SELECTOR =
  'script, style, noscript, template, textarea, select, option, [aria-hidden="true"], [hidden], [inert]'

function collectRegionText(region: Rect, maxLength: number): string {
  if (maxLength <= 0) return ''
  const container = document.body ?? document.documentElement
  if (container === null) return ''
  const parts: string[] = []
  let total = 0
  const range = document.createRange()
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (parent === null || parent.closest(REGION_SKIP_SELECTOR) !== null) return NodeFilter.FILTER_REJECT
      if (isElementHidden(parent)) return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    },
  })
  let node = walker.nextNode()
  while (node !== null && total < maxLength) {
    const textNode = node as Text
    const text = redactSecrets(normalizeText(textNode.data))
    if (text !== '') {
      let hit = false
      try {
        range.selectNodeContents(textNode)
        hit = Array.from(range.getClientRects()).some((rect) => intersects(rect, region))
      } catch {
        hit = false
      }
      if (hit) {
        const separator = parts.length === 0 ? '' : ' '
        const room = maxLength - total - separator.length
        if (room <= 0) break
        const piece = text.length > room ? text.slice(0, room) : text
        parts.push(piece)
        total += separator.length + piece.length
        if (piece.length < text.length) break
      }
    }
    node = walker.nextNode()
  }
  return redactSecrets(parts.join(' '))
}

export function describeRegion(rect: Rect): RegionMetadata {
  const text = collectRegionText(rect, LIMITS.maxRegionTextLength)
  return text === '' ? {} : { text }
}
