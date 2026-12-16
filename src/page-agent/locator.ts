import { LIMITS, type LocatorCandidate } from '../shared/contract'
import { redactSecrets } from '../shared/redact'

const SHORT_TEXT_LIMIT = 80
const GENERATED_PREFIX = /^(?:ember|react|radix|headlessui|mui|chakra|rc|ng|vue|svelte|sc|css|jsx|emotion|styled|tw)[-_]/i
const NAME_FROM_CONTENT_ROLES = new Set([
  'button',
  'link',
  'heading',
  'checkbox',
  'radio',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'switch',
  'tab',
  'treeitem',
  'cell',
  'gridcell',
  'columnheader',
  'rowheader',
  'tooltip',
])

const ROLE_PEER_SELECTOR = [
  '[role]',
  'button',
  'a[href]',
  'area[href]',
  'input',
  'textarea',
  'select',
  'img',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'summary',
  'nav',
  'main',
  'header',
  'footer',
  'form',
].join(', ')

const SKIP_TEXT_SELECTOR =
  'script, style, noscript, template, textarea, select, option, [aria-hidden="true"], [hidden], [inert]'

type VisibilityElement = Element & {
  checkVisibility?: (options?: { checkOpacity?: boolean; checkVisibilityCSS?: boolean }) => boolean
}

function hasHiddenAttribute(element: Element): boolean {
  if (element.hasAttribute('hidden') || element.hasAttribute('inert')) return true
  return (element.getAttribute('aria-hidden') ?? '').toLowerCase() === 'true'
}

export function isElementHidden(element: Element): boolean {
  let current: Element | null = element
  while (current !== null) {
    if (hasHiddenAttribute(current)) return true
    const check: VisibilityElement['checkVisibility'] = (current as VisibilityElement).checkVisibility
    if (typeof check === 'function') {
      try {
        if (check.call(current, { checkOpacity: true, checkVisibilityCSS: true })) return false
      } catch {
        // Fall through to computed-style checks.
      }
      try {
        const style = window.getComputedStyle(current)
        if (style.display === 'contents') {
          if (style.opacity === '0' || style.visibility === 'hidden' || style.visibility === 'collapse') return true
          current = current.parentElement
          continue
        }
        return true
      } catch {
        return false
      }
    }
    let style: CSSStyleDeclaration
    try {
      style = window.getComputedStyle(current)
    } catch {
      return false
    }
    if (style.display === 'contents') {
      if (style.opacity === '0' || style.visibility === 'hidden' || style.visibility === 'collapse') return true
      current = current.parentElement
      continue
    }
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return true
    if (style.opacity === '0') return true
    return false
  }
  return false
}

export function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

export function isStableId(value: string): boolean {
  const id = value.trim()
  if (id === '' || id.length > 80) return false
  if (id.includes(':')) return false
  if (/^\d+$/.test(id)) return false
  if (/^[0-9a-f]{8,}$/i.test(id)) return false
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id)) return false
  if (GENERATED_PREFIX.test(id) && /\d/.test(id)) return false
  if (/^[a-z]+[-_]?\d{6,}$/i.test(id)) return false
  return true
}

export function isHashedClass(value: string): boolean {
  const name = value.trim()
  if (name === '' || name.length > 80) return true
  if (name.includes(':')) return true
  if (GENERATED_PREFIX.test(name)) return true
  if (/^(?:is|has|js|state)-/i.test(name)) return true
  if (/^[0-9a-f]{5,}$/i.test(name)) return true
  if (/\d{4,}/.test(name)) return true
  return false
}

export function stableClasses(element: Element): string[] {
  const classes: string[] = []
  for (const raw of Array.from(element.classList)) {
    if (isHashedClass(raw)) continue
    classes.push(raw)
    if (classes.length >= LIMITS.maxClasses) break
  }
  return classes
}

function scopeRoot(element: Element): Document | ShadowRoot {
  const root = element.getRootNode()
  return root instanceof ShadowRoot ? root : document
}

function cssString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\a ')
    .replace(/\r/g, '\\d ')
}

function uniqueInRoot(root: Document | ShadowRoot, selector: string): boolean {
  try {
    return root.querySelectorAll(selector).length === 1
  } catch {
    return false
  }
}

function resolveById(root: Document | ShadowRoot, id: string): Element | null {
  return root.getElementById(id)
}

function labelText(element: Element): string {
  const withLabels = element as Element & { labels?: NodeListOf<HTMLLabelElement> | null }
  const labels = withLabels.labels
  if (labels === null || labels === undefined) return ''
  return normalizeText(Array.from(labels, (label) => label.textContent ?? '').join(' '))
}

function ariaLabelledByText(element: Element): string {
  const value = element.getAttribute('aria-labelledby')?.trim() ?? ''
  if (value === '') return ''
  const root = scopeRoot(element)
  const pieces: string[] = []
  for (const id of value.split(/\s+/)) {
    const referenced = resolveById(root, id)
    if (referenced === null) continue
    const text = normalizeText(referenced.textContent ?? '')
    if (text !== '') pieces.push(text)
  }
  return pieces.join(' ')
}

export function computedRole(element: Element): string | null {
  const explicit = element.getAttribute('role')?.trim().split(/\s+/)[0]?.toLowerCase()
  if (explicit !== undefined && explicit !== '') return explicit

  const tag = element.tagName.toLowerCase()
  if (tag === 'button' || tag === 'summary') return 'button'
  if (tag === 'a' || tag === 'area') return element.hasAttribute('href') ? 'link' : null
  if (tag === 'textarea') return 'textbox'
  if (tag === 'select') return 'combobox'
  if (tag === 'img') return 'img'
  if (/^h[1-6]$/.test(tag)) return 'heading'
  if (tag === 'ul' || tag === 'ol') return 'list'
  if (tag === 'li') return 'listitem'
  if (tag === 'table') return 'table'
  if (tag === 'nav') return 'navigation'
  if (tag === 'main') return 'main'
  if (tag === 'header') return 'banner'
  if (tag === 'footer') return 'contentinfo'
  if (tag === 'form') return 'form'
  if (tag === 'input') {
    const type = (element.getAttribute('type') ?? 'text').toLowerCase()
    if (type === 'hidden') return null
    if (type === 'button' || type === 'submit' || type === 'reset' || type === 'image') return 'button'
    if (type === 'checkbox') return 'checkbox'
    if (type === 'radio') return 'radio'
    if (type === 'range') return 'slider'
    if (type === 'number') return 'spinbutton'
    if (type === 'search') return 'searchbox'
    return 'textbox'
  }
  return null
}

function supportsNameFromContent(element: Element): boolean {
  const role = computedRole(element)
  return role !== null && NAME_FROM_CONTENT_ROLES.has(role)
}

function textNodeVisible(node: Text, range: Range): boolean {
  try {
    range.selectNodeContents(node)
    return range.getClientRects().length > 0
  } catch {
    return false
  }
}

export function visibleText(element: Element, maxLength: number = LIMITS.maxTextLength): string {
  if (maxLength <= 0) return ''
  const parts: string[] = []
  let total = 0
  const range = document.createRange()
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (parent === null || parent.closest(SKIP_TEXT_SELECTOR) !== null) return NodeFilter.FILTER_REJECT
      if (isElementHidden(parent)) return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    },
  })
  let node = walker.nextNode()
  while (node !== null && total < maxLength) {
    const textNode = node as Text
    if (textNodeVisible(textNode, range)) {
      const text = redactSecrets(normalizeText(textNode.data))
      if (text !== '') {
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

function accessibleNameRaw(element: Element): string {
  const ariaLabel = normalizeText(element.getAttribute('aria-label') ?? '')
  if (ariaLabel !== '') return ariaLabel.slice(0, LIMITS.maxTextLength)

  const labelledBy = ariaLabelledByText(element)
  if (labelledBy !== '') return labelledBy.slice(0, LIMITS.maxTextLength)

  const labels = labelText(element)
  if (labels !== '') return labels.slice(0, LIMITS.maxTextLength)

  const tag = element.tagName.toLowerCase()
  if (tag === 'img' || tag === 'area' || (tag === 'input' && (element.getAttribute('type') ?? '').toLowerCase() === 'image')) {
    const alt = normalizeText(element.getAttribute('alt') ?? '')
    if (alt !== '') return alt.slice(0, LIMITS.maxTextLength)
  }

  if (tag === 'input' || tag === 'textarea') {
    const placeholder = normalizeText(element.getAttribute('placeholder') ?? '')
    if (placeholder !== '') return placeholder.slice(0, LIMITS.maxTextLength)
  }

  const title = normalizeText(element.getAttribute('title') ?? '')
  if (title !== '') return title.slice(0, LIMITS.maxTextLength)

  if (supportsNameFromContent(element)) {
    return visibleText(element, LIMITS.maxTextLength)
  }
  return ''
}

export function accessibleName(element: Element): string {
  return redactSecrets(accessibleNameRaw(element)).slice(0, LIMITS.maxTextLength)
}

function rolePeers(element: Element, role: string): Element[] {
  const root = scopeRoot(element)
  const possible = Array.from(root.querySelectorAll(ROLE_PEER_SELECTOR))
  return possible.filter((candidate) => computedRole(candidate) === role && accessibleName(candidate) === accessibleName(element))
}

function textPeers(element: Element, text: string): Element[] {
  const root = scopeRoot(element)
  const tag = element.tagName.toLowerCase()
  let peers: Element[]
  try {
    peers = Array.from(root.querySelectorAll(tag))
  } catch {
    return []
  }
  return peers.filter((candidate) => visibleText(candidate, SHORT_TEXT_LIMIT + 1) === text)
}

function testAttributeCandidate(element: Element, root: Document | ShadowRoot): LocatorCandidate | null {
  for (const attribute of ['data-testid', 'data-test', 'data-qa']) {
    if (!element.hasAttribute(attribute)) continue
    const value = (element.getAttribute(attribute) ?? '').trim()
    if (value === '' || value.length > LIMITS.maxLocatorValueLength) continue
    const selector = `[${attribute}="${cssString(value)}"]`
    return { kind: 'testid', value, unique: uniqueInRoot(root, selector) }
  }
  return null
}

function idCandidate(element: Element, root: Document | ShadowRoot): LocatorCandidate | null {
  const id = element.getAttribute('id')?.trim() ?? ''
  if (!isStableId(id) || id.length > LIMITS.maxLocatorValueLength) return null
  const selector = `#${CSS.escape(id)}`
  if (!uniqueInRoot(root, selector)) return null
  return { kind: 'id', value: id, unique: true }
}

function roleCandidate(element: Element): LocatorCandidate | null {
  const role = computedRole(element)
  if (role === null) return null
  const name = accessibleName(element)
  if (name === '') return null
  if (rolePeers(element, role).length !== 1) return null
  const value = `${role} "${name}"`.slice(0, LIMITS.maxLocatorValueLength)
  return { kind: 'role', value, unique: true }
}

function textCandidate(element: Element): LocatorCandidate | null {
  const text = visibleText(element, SHORT_TEXT_LIMIT + 1)
  if (text === '' || text.length > SHORT_TEXT_LIMIT) return null
  if (textPeers(element, text).length !== 1) return null
  return { kind: 'text', value: text, unique: true }
}

function stableClassSelector(element: Element): string {
  const tag = element.tagName.toLowerCase()
  const classes = stableClasses(element).slice(0, 3)
  if (classes.length === 0) return tag
  return `${tag}${classes.map((name) => `.${CSS.escape(name)}`).join('')}`
}

function structuralCssPath(element: Element, root: Document | ShadowRoot, includeClasses: boolean): string {
  const segments: string[] = []
  let current: Element | null = element
  for (let depth = 0; current !== null && depth < 8; depth += 1) {
    const node: Element = current
    const id = node.getAttribute('id')?.trim() ?? ''
    const idSelector = isStableId(id) ? `#${CSS.escape(id)}` : ''
    if (idSelector !== '' && uniqueInRoot(root, idSelector)) {
      segments.unshift(idSelector)
      break
    }
    let segment = includeClasses ? stableClassSelector(node) : node.tagName.toLowerCase()
    const parent: Element | null = node.parentElement
    if (parent !== null) {
      const sameTag = Array.from(parent.children).filter((child) => child.tagName === node.tagName)
      if (sameTag.length > 1) {
        segment += `:nth-of-type(${sameTag.indexOf(node) + 1})`
      }
    }
    segments.unshift(segment)
    if (node === document.body) break
    if (root instanceof ShadowRoot && parent === null) break
    current = parent
  }
  return segments.join(' > ')
}

function boundedCssPath(element: Element, root: Document | ShadowRoot): string {
  const detailed = structuralCssPath(element, root, true)
  if (detailed !== '' && detailed.length <= LIMITS.maxLocatorValueLength) return detailed
  const tagOnly = structuralCssPath(element, root, false)
  if (tagOnly !== '' && tagOnly.length <= LIMITS.maxLocatorValueLength) return tagOnly
  const tag = element.tagName.toLowerCase()
  return tag !== '' && tag.length <= LIMITS.maxLocatorValueLength ? tag : '*'
}

function cssCandidate(element: Element, root: Document | ShadowRoot): LocatorCandidate {
  const tag = element.tagName.toLowerCase()
  const id = element.getAttribute('id')?.trim() ?? ''
  const idSelector = isStableId(id) ? `#${CSS.escape(id)}` : ''
  if (idSelector !== '' && uniqueInRoot(root, idSelector)) {
    return { kind: 'css', value: idSelector, unique: true }
  }
  const classSelector = stableClassSelector(element)
  if (classSelector !== tag && uniqueInRoot(root, classSelector)) {
    return { kind: 'css', value: classSelector, unique: true }
  }
  const path = boundedCssPath(element, root)
  return { kind: 'css', value: path, unique: uniqueInRoot(root, path) }
}

export function candidateLocators(element: Element): LocatorCandidate[] {
  const root = scopeRoot(element)
  const candidates: LocatorCandidate[] = []
  const test = testAttributeCandidate(element, root)
  if (test !== null) candidates.push(test)
  const id = idCandidate(element, root)
  if (id !== null) candidates.push(id)
  const role = roleCandidate(element)
  if (role !== null) candidates.push(role)
  const text = textCandidate(element)
  if (text !== null) candidates.push(text)
  const css = cssCandidate(element, root)
  candidates.push(css)
  return candidates
    .slice(0, LIMITS.maxLocators)
    .map((candidate) => ({ ...candidate, value: redactSecrets(candidate.value) }))
}
