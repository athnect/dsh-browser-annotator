import {
  LIMITS,
  type PendingSelection,
  type RawSelection,
  type Rect,
  type Scope,
  type Viewport,
} from './contract'
import { normalizeHttpUrl } from './url'
import { parseRawSelection } from './validate'

export const BROWSER_TOOL_NAMES = [
  'browser_navigate',
  'browser_snapshot',
  'browser_annotate',
  'browser_annotations',
  'browser_click',
  'browser_type',
  'browser_press_key',
  'browser_scroll',
] as const

export type BrowserToolName = (typeof BROWSER_TOOL_NAMES)[number]

export const BRIDGE_COMMAND_NAMES = [
  'navigate',
  'snapshot',
  'annotate',
  'annotations',
  'click',
  'type',
  'press_key',
  'scroll',
] as const

export type BridgeCommandName = (typeof BRIDGE_COMMAND_NAMES)[number]

export const COMMAND_FOR_TOOL: Record<BrowserToolName, BridgeCommandName> = {
  browser_navigate: 'navigate',
  browser_snapshot: 'snapshot',
  browser_annotate: 'annotate',
  browser_annotations: 'annotations',
  browser_click: 'click',
  browser_type: 'type',
  browser_press_key: 'press_key',
  browser_scroll: 'scroll',
}

export const TOOL_FOR_COMMAND: Record<BridgeCommandName, BrowserToolName> = {
  navigate: 'browser_navigate',
  snapshot: 'browser_snapshot',
  annotate: 'browser_annotate',
  annotations: 'browser_annotations',
  click: 'browser_click',
  type: 'browser_type',
  press_key: 'browser_press_key',
  scroll: 'browser_scroll',
}

export const PRESS_KEYS = [
  'Enter',
  'Escape',
  'Tab',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Space',
] as const

export type PressKey = (typeof PRESS_KEYS)[number]

export const BROWSER_ERROR_CODES = [
  'session-unavailable',
  'browser-not-open',
  'browser-hidden',
  'browser-unavailable',
  'browser-busy',
  'agent-unavailable',
  'invalid-url',
  'navigation-failed',
  'navigation-timeout',
  'invalid-command',
  'invalid-target',
  'stale-ref',
  'target-not-editable',
  'target-disabled',
  'selection-limit',
  'not-found',
  'cancelled',
  'timeout',
  'bridge-error',
  'internal-error',
] as const

export type BrowserErrorCode = (typeof BROWSER_ERROR_CODES)[number]

export interface BrowserError {
  code: BrowserErrorCode
  message: string
}

export type ScrollDirection = 'up' | 'down' | 'left' | 'right'

export interface ScrollPoint {
  x: number
  y: number
}

export interface SnapshotPage {
  url: string
  title: string
  viewport: Viewport
  scroll: ScrollPoint
}

export interface PageState extends SnapshotPage {
  loading: boolean
  error?: string
}

export interface SnapshotElement {
  ref: string
  tag: string
  role?: string
  name?: string
  text?: string
  rect: Rect
  disabled: boolean
}

export interface AnnotationSummary {
  id: string
  order: number
  scope: Scope
  label: string
  pageTitle: string
  pageUrl: string
  comment: string
  capturedAt: string
  locatorCount: number
}

export interface NavigateCommandArgs {
  action: 'open' | 'back' | 'forward' | 'reload'
  url?: string
}

export interface SnapshotCommandArgs {
  includeText: boolean
  maxElements: number
  maxTextLength: number
}

export type AnnotateTarget = { ref: string } | { rect: Rect }

export interface AnnotateCommandArgs {
  target?: AnnotateTarget
  mode: 'element' | 'region'
  comment: string
}

export interface AnnotationsCommandArgs {
  action: 'list' | 'remove' | 'clear'
  id?: string
  detail: 'summary' | 'full'
}

export interface ClickCommandArgs {
  ref: string
}

export interface TypeCommandArgs {
  ref: string
  text: string
  submit: boolean
}

export interface PressKeyCommandArgs {
  key: PressKey
}

export interface ScrollCommandArgs {
  ref?: string
  direction?: ScrollDirection
  amount?: number
}

export interface CommandArgsMap {
  navigate: NavigateCommandArgs
  snapshot: SnapshotCommandArgs
  annotate: AnnotateCommandArgs
  annotations: AnnotationsCommandArgs
  click: ClickCommandArgs
  type: TypeCommandArgs
  press_key: PressKeyCommandArgs
  scroll: ScrollCommandArgs
}

export type CommandArgs = CommandArgsMap[BridgeCommandName]

export interface TargetSummary {
  ref: string
  label: string
}

export interface NavigateCommandResult {
  page: PageState
  ready: boolean
  loading: boolean
}

export interface SnapshotCommandResult {
  page: PageState
  text?: string
  elements: SnapshotElement[]
  elementsTruncated: boolean
  annotations: AnnotationSummary[]
}

export interface AnnotateCommandResult {
  selection: PendingSelection
  pendingCount: number
}

export interface AnnotationsCommandResult {
  count: number
  items: Array<AnnotationSummary | PendingSelection>
  truncated?: boolean
}

export interface ClickCommandResult {
  target: TargetSummary
  via: 'native' | 'dom'
  page: PageState
}

export interface TypeCommandResult {
  target: TargetSummary
  insertedLength: number
  submitted: boolean
  page: PageState
}

export interface PressKeyCommandResult {
  key: PressKey
  via: 'native' | 'dom'
  page: PageState
}

export interface ScrollCommandResult {
  scroll: ScrollPoint
  target?: TargetSummary
  page: PageState
}

export interface CommandResultMap {
  navigate: NavigateCommandResult
  snapshot: SnapshotCommandResult
  annotate: AnnotateCommandResult
  annotations: AnnotationsCommandResult
  click: ClickCommandResult
  type: TypeCommandResult
  press_key: PressKeyCommandResult
  scroll: ScrollCommandResult
}

export type CommandResult = CommandResultMap[BridgeCommandName]

export type AgentRunCommand =
  | ({ action: 'snapshot' } & SnapshotCommandArgs)
  | { action: 'annotate_ref'; ref: string }
  | { action: 'annotate_region'; rect: Rect }
  | { action: 'prepare_click'; ref: string }
  | { action: 'click_fallback'; ref: string }
  | { action: 'prepare_type'; ref: string }
  | { action: 'type_fallback'; ref: string; text: string }
  | { action: 'press_fallback'; key: PressKey }
  | ({ action: 'scroll' } & ScrollCommandArgs)

export type AgentRunOutcome =
  | {
      ok: true
      action: 'snapshot'
      page: SnapshotPage
      text?: string
      elements: SnapshotElement[]
      elementsTruncated: boolean
    }
  | { ok: true; action: 'annotate_ref' | 'annotate_region'; selection: RawSelection }
  | { ok: true; action: 'prepare_click'; target: TargetSummary; center: ScrollPoint }
  | { ok: true; action: 'click_fallback'; target: TargetSummary }
  | { ok: true; action: 'prepare_type'; target: TargetSummary }
  | { ok: true; action: 'type_fallback'; target: TargetSummary; length: number }
  | { ok: true; action: 'press_fallback'; key: PressKey }
  | { ok: true; action: 'scroll'; scroll: ScrollPoint; target?: TargetSummary }
  | { ok: false; error: BrowserError }

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasKeys(value: unknown, required: readonly string[], optional: readonly string[] = []): value is UnknownRecord {
  if (!isRecord(value)) return false
  const allowed = new Set([...required, ...optional])
  return Object.keys(value).every((key) => allowed.has(key)) && required.every((key) => key in value)
}

function isText(value: unknown, max: number, allowEmpty = true): value is string {
  return typeof value === 'string' && value.length <= max && (allowEmpty || value.trim() !== '')
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function isRef(value: unknown): value is string {
  return typeof value === 'string' && /^e[1-9][0-9]*$/.test(value)
}

function isPressKey(value: unknown): value is PressKey {
  return typeof value === 'string' && (PRESS_KEYS as readonly string[]).includes(value)
}

function isDirection(value: unknown): value is ScrollDirection {
  return value === 'up' || value === 'down' || value === 'left' || value === 'right'
}

function isErrorCode(value: unknown): value is BrowserErrorCode {
  return typeof value === 'string' && (BROWSER_ERROR_CODES as readonly string[]).includes(value)
}

function isHttpUrl(value: unknown, max: number): value is string {
  return isText(value, max, false) && normalizeHttpUrl(value).ok
}

function parseRect(value: unknown): Rect | null {
  if (!hasKeys(value, ['x', 'y', 'width', 'height'])) return null
  const { x, y, width, height } = value
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(width) || !isFiniteNumber(height)) return null
  if (width < 0 || height < 0) return null
  return { x, y, width, height }
}

function parseViewport(value: unknown): Viewport | null {
  if (!hasKeys(value, ['width', 'height', 'dpr'])) return null
  const { width, height, dpr } = value
  if (!isFiniteNumber(width) || !isFiniteNumber(height) || !isFiniteNumber(dpr)) return null
  if (width <= 0 || height <= 0 || dpr <= 0) return null
  return { width, height, dpr }
}

function parseScrollPoint(value: unknown): ScrollPoint | null {
  if (!hasKeys(value, ['x', 'y'])) return null
  return isFiniteNumber(value.x) && isFiniteNumber(value.y) ? { x: value.x, y: value.y } : null
}

function parseSnapshotPage(value: unknown): SnapshotPage | null {
  if (!hasKeys(value, ['url', 'title', 'viewport', 'scroll'])) return null
  if (!isHttpUrl(value.url, LIMITS.maxUrlLength)) return null
  if (!isText(value.title, LIMITS.maxPageTitleLength, true)) return null
  const viewport = parseViewport(value.viewport)
  const scroll = parseScrollPoint(value.scroll)
  if (viewport === null || scroll === null) return null
  return { url: value.url, title: value.title, viewport, scroll }
}

function parsePageState(value: unknown): PageState | null {
  if (!hasKeys(value, ['url', 'title', 'viewport', 'scroll', 'loading'], ['error'])) return null
  const page = parseSnapshotPage({
    url: value.url,
    title: value.title,
    viewport: value.viewport,
    scroll: value.scroll,
  })
  if (page === null || typeof value.loading !== 'boolean') return null
  const output: PageState = { ...page, loading: value.loading }
  if (value.error !== undefined) {
    if (!isText(value.error, LIMITS.maxErrorLength, true)) return null
    output.error = value.error
  }
  return output
}

function parseSnapshotElement(value: unknown): SnapshotElement | null {
  if (!hasKeys(value, ['ref', 'tag', 'rect', 'disabled'], ['role', 'name', 'text'])) return null
  if (!isRef(value.ref) || !isText(value.tag, LIMITS.maxTagLength, false)) return null
  const rect = parseRect(value.rect)
  if (rect === null || typeof value.disabled !== 'boolean') return null
  const output: SnapshotElement = { ref: value.ref, tag: value.tag, rect, disabled: value.disabled }
  if (value.role !== undefined) {
    if (!isText(value.role, LIMITS.maxRoleLength, true)) return null
    output.role = value.role
  }
  if (value.name !== undefined) {
    if (!isText(value.name, LIMITS.maxSnapshotLabelLength, true)) return null
    output.name = value.name
  }
  if (value.text !== undefined) {
    if (!isText(value.text, LIMITS.maxSnapshotLabelLength, true)) return null
    output.text = value.text
  }
  return output
}

function parseSnapshotElements(value: unknown, max: number): SnapshotElement[] | null {
  if (!Array.isArray(value) || value.length > max || value.length > LIMITS.maxSnapshotElements) return null
  const output: SnapshotElement[] = []
  for (const entry of value) {
    const parsed = parseSnapshotElement(entry)
    if (parsed === null) return null
    output.push(parsed)
  }
  return output
}

function parseTargetSummary(value: unknown): TargetSummary | null {
  if (!hasKeys(value, ['ref', 'label'])) return null
  if (!isRef(value.ref) || !isText(value.label, LIMITS.maxLabelLength, false)) return null
  return { ref: value.ref, label: value.label }
}

function parseAnnotationSummary(value: unknown): AnnotationSummary | null {
  if (
    !hasKeys(value, [
      'id',
      'order',
      'scope',
      'label',
      'pageTitle',
      'pageUrl',
      'comment',
      'capturedAt',
      'locatorCount',
    ])
  ) {
    return null
  }
  if (!isText(value.id, 200, false) || !isIntegerInRange(value.order, 1, Number.MAX_SAFE_INTEGER)) return null
  if (value.scope !== 'element' && value.scope !== 'region') return null
  if (!isText(value.label, LIMITS.maxLabelLength, false)) return null
  if (!isText(value.pageTitle, LIMITS.maxPageTitleLength, true)) return null
  if (!isHttpUrl(value.pageUrl, LIMITS.maxUrlLength)) return null
  if (!isText(value.comment, LIMITS.maxCommentLength, true)) return null
  if (!isText(value.capturedAt, 64, false)) return null
  if (!isIntegerInRange(value.locatorCount, 0, LIMITS.maxLocators)) return null
  return {
    id: value.id,
    order: value.order,
    scope: value.scope,
    label: value.label,
    pageTitle: value.pageTitle,
    pageUrl: value.pageUrl,
    comment: value.comment,
    capturedAt: value.capturedAt,
    locatorCount: value.locatorCount,
  }
}

function parsePendingSelection(value: unknown): PendingSelection | null {
  if (
    !hasKeys(value, ['id', 'order', 'capturedAt', 'comment', 'scope', 'rect', 'documentRect', 'page', 'label'], [
      'element',
      'region',
    ])
  ) {
    return null
  }
  if (!isText(value.id, 200, false) || !isIntegerInRange(value.order, 1, Number.MAX_SAFE_INTEGER)) return null
  if (!isText(value.capturedAt, 64, false) || !isText(value.comment, LIMITS.maxCommentLength, true)) return null
  const raw = { ...value }
  delete raw.id
  delete raw.order
  delete raw.capturedAt
  delete raw.comment
  const selection = parseRawSelection(raw)
  if (selection === null) return null
  return {
    ...selection,
    id: value.id,
    order: value.order,
    capturedAt: value.capturedAt,
    comment: value.comment,
  }
}

export function parseBrowserError(raw: unknown): BrowserError | null {
  if (!hasKeys(raw, ['code', 'message'])) return null
  if (!isErrorCode(raw.code) || !isText(raw.message, LIMITS.maxErrorLength, false)) return null
  return { code: raw.code, message: raw.message }
}

function parseSnapshotArgs(raw: UnknownRecord): SnapshotCommandArgs | null {
  const includeText = raw.includeText === undefined ? true : raw.includeText
  const maxElements = raw.maxElements === undefined ? 40 : raw.maxElements
  const maxTextLength = raw.maxTextLength === undefined ? 1500 : raw.maxTextLength
  if (typeof includeText !== 'boolean') return null
  if (!isIntegerInRange(maxElements, 1, LIMITS.maxSnapshotElements)) return null
  if (!isIntegerInRange(maxTextLength, 0, LIMITS.maxSnapshotTextLength)) return null
  return { includeText, maxElements, maxTextLength }
}

function parseScrollArgs(raw: UnknownRecord): ScrollCommandArgs | null {
  const hasRef = raw.ref !== undefined
  const hasDirection = raw.direction !== undefined
  if (hasRef === hasDirection) return null
  if (hasRef) {
    if (raw.amount !== undefined || !isRef(raw.ref)) return null
    return { ref: raw.ref }
  }
  if (!isDirection(raw.direction)) return null
  const amount = raw.amount === undefined ? 600 : raw.amount
  if (!isIntegerInRange(amount, 1, LIMITS.maxScrollAmount)) return null
  return { direction: raw.direction, amount }
}

export function parseBridgeCommandArgs(name: BridgeCommandName, raw: unknown): CommandArgs | null {
  if (!(BRIDGE_COMMAND_NAMES as readonly string[]).includes(name)) return null
  if (!isRecord(raw)) return null
  switch (name) {
    case 'navigate': {
      if (!hasKeys(raw, [], ['action', 'url'])) return null
      const action = raw.action === undefined ? 'open' : raw.action
      if (action !== 'open' && action !== 'back' && action !== 'forward' && action !== 'reload') return null
      if (action === 'open') {
        if (!isText(raw.url, LIMITS.maxUrlLength, false)) return null
        return { action, url: raw.url }
      }
      if (raw.url !== undefined) return null
      return { action, url: undefined }
    }
    case 'snapshot': {
      if (!hasKeys(raw, [], ['includeText', 'maxElements', 'maxTextLength'])) return null
      return parseSnapshotArgs(raw)
    }
    case 'annotate': {
      if (!hasKeys(raw, [], ['target', 'mode', 'comment'])) return null
      const comment = raw.comment === undefined ? '' : raw.comment
      if (!isText(comment, LIMITS.maxCommentLength, true)) return null
      const mode = raw.mode === undefined ? 'element' : raw.mode
      if (mode !== 'element' && mode !== 'region') return null
      if (raw.target === undefined) return { target: undefined, mode, comment }
      if (!isRecord(raw.target) || !hasKeys(raw.target, [], ['ref', 'rect'])) return null
      const hasRef = raw.target.ref !== undefined
      const hasRect = raw.target.rect !== undefined
      if (hasRef === hasRect) return null
      if (hasRef) {
        if (!isRef(raw.target.ref) || (raw.mode !== undefined && mode !== 'element')) return null
        return { target: { ref: raw.target.ref }, mode: 'element', comment }
      }
      const rect = parseRect(raw.target.rect)
      if (rect === null || (raw.mode !== undefined && mode !== 'region')) return null
      return { target: { rect }, mode: 'region', comment }
    }
    case 'annotations': {
      if (!hasKeys(raw, [], ['action', 'id', 'detail'])) return null
      const action = raw.action === undefined ? 'list' : raw.action
      if (action !== 'list' && action !== 'remove' && action !== 'clear') return null
      const detail = raw.detail === undefined ? 'summary' : raw.detail
      if (detail !== 'summary' && detail !== 'full') return null
      if (action === 'remove') {
        if (!isText(raw.id, 200, false)) return null
        return { action, id: raw.id, detail }
      }
      if (raw.id !== undefined) return null
      return { action, detail }
    }
    case 'click': {
      if (!hasKeys(raw, ['ref']) || !isRef(raw.ref)) return null
      return { ref: raw.ref }
    }
    case 'type': {
      if (!hasKeys(raw, ['ref', 'text'], ['submit'])) return null
      if (!isRef(raw.ref) || !isText(raw.text, LIMITS.maxTypeTextLength, true)) return null
      const submit = raw.submit === undefined ? false : raw.submit
      if (typeof submit !== 'boolean') return null
      return { ref: raw.ref, text: raw.text, submit }
    }
    case 'press_key': {
      if (!hasKeys(raw, ['key']) || !isPressKey(raw.key)) return null
      return { key: raw.key }
    }
    case 'scroll': {
      if (!hasKeys(raw, [], ['ref', 'direction', 'amount'])) return null
      return parseScrollArgs(raw)
    }
  }
}

export function parseAgentRunCommand(raw: unknown): AgentRunCommand | null {
  if (!isRecord(raw) || typeof raw.action !== 'string') return null
  switch (raw.action) {
    case 'snapshot': {
      if (!hasKeys(raw, ['action'], ['includeText', 'maxElements', 'maxTextLength'])) return null
      const parsed = parseSnapshotArgs(raw)
      return parsed === null ? null : { action: 'snapshot', ...parsed }
    }
    case 'annotate_ref': {
      if (!hasKeys(raw, ['action', 'ref']) || !isRef(raw.ref)) return null
      return { action: 'annotate_ref', ref: raw.ref }
    }
    case 'annotate_region': {
      if (!hasKeys(raw, ['action', 'rect'])) return null
      const rect = parseRect(raw.rect)
      return rect === null ? null : { action: 'annotate_region', rect }
    }
    case 'prepare_click':
    case 'click_fallback':
    case 'prepare_type': {
      if (!hasKeys(raw, ['action', 'ref']) || !isRef(raw.ref)) return null
      return { action: raw.action, ref: raw.ref }
    }
    case 'type_fallback': {
      if (!hasKeys(raw, ['action', 'ref', 'text'])) return null
      if (!isRef(raw.ref) || !isText(raw.text, LIMITS.maxTypeTextLength, true)) return null
      return { action: 'type_fallback', ref: raw.ref, text: raw.text }
    }
    case 'press_fallback': {
      if (!hasKeys(raw, ['action', 'key']) || !isPressKey(raw.key)) return null
      return { action: 'press_fallback', key: raw.key }
    }
    case 'scroll': {
      if (!hasKeys(raw, ['action'], ['ref', 'direction', 'amount'])) return null
      const parsed = parseScrollArgs(raw)
      return parsed === null ? null : { action: 'scroll', ...parsed }
    }
    default:
      return null
  }
}

export function parseAgentRunResult(command: AgentRunCommand, raw: unknown): AgentRunOutcome | null {
  if (!isRecord(raw)) return null
  if (raw.ok === false) {
    if (!hasKeys(raw, ['ok', 'error'])) return null
    const error = parseBrowserError(raw.error)
    return error === null ? null : { ok: false, error }
  }
  if (raw.ok !== true) return null
  switch (command.action) {
    case 'snapshot': {
      if (!hasKeys(raw, ['ok', 'action', 'page', 'elements', 'elementsTruncated'], ['text'])) return null
      if (raw.action !== 'snapshot') return null
      const page = parseSnapshotPage(raw.page)
      const elements = parseSnapshotElements(raw.elements, command.maxElements)
      if (page === null || elements === null || typeof raw.elementsTruncated !== 'boolean') return null
      const outcome: AgentRunOutcome = {
        ok: true,
        action: 'snapshot',
        page,
        elements,
        elementsTruncated: raw.elementsTruncated,
      }
      if (raw.text !== undefined) {
        if (!isText(raw.text, LIMITS.maxSnapshotTextLength, true)) return null
        outcome.text = raw.text
      }
      return outcome
    }
    case 'annotate_ref':
    case 'annotate_region': {
      if (!hasKeys(raw, ['ok', 'action', 'selection']) || raw.action !== command.action) return null
      const selection = parseRawSelection(raw.selection)
      if (selection === null) return null
      if (command.action === 'annotate_ref' && selection.scope !== 'element') return null
      if (command.action === 'annotate_region' && selection.scope !== 'region') return null
      return { ok: true, action: command.action, selection }
    }
    case 'prepare_click': {
      if (!hasKeys(raw, ['ok', 'action', 'target', 'center']) || raw.action !== 'prepare_click') return null
      const target = parseTargetSummary(raw.target)
      const center = parseScrollPoint(raw.center)
      if (target === null || center === null || target.ref !== command.ref) return null
      return { ok: true, action: 'prepare_click', target, center }
    }
    case 'click_fallback': {
      if (!hasKeys(raw, ['ok', 'action', 'target']) || raw.action !== 'click_fallback') return null
      const target = parseTargetSummary(raw.target)
      return target === null || target.ref !== command.ref ? null : { ok: true, action: 'click_fallback', target }
    }
    case 'prepare_type': {
      if (!hasKeys(raw, ['ok', 'action', 'target']) || raw.action !== 'prepare_type') return null
      const target = parseTargetSummary(raw.target)
      return target === null || target.ref !== command.ref ? null : { ok: true, action: 'prepare_type', target }
    }
    case 'type_fallback': {
      if (!hasKeys(raw, ['ok', 'action', 'target', 'length']) || raw.action !== 'type_fallback') return null
      const target = parseTargetSummary(raw.target)
      if (target === null || target.ref !== command.ref) return null
      if (!isIntegerInRange(raw.length, 0, LIMITS.maxTypeTextLength)) return null
      return { ok: true, action: 'type_fallback', target, length: raw.length }
    }
    case 'press_fallback': {
      if (!hasKeys(raw, ['ok', 'action', 'key']) || raw.action !== 'press_fallback') return null
      if (!isPressKey(raw.key) || raw.key !== command.key) return null
      return { ok: true, action: 'press_fallback', key: raw.key }
    }
    case 'scroll': {
      if (!hasKeys(raw, ['ok', 'action', 'scroll'], ['target']) || raw.action !== 'scroll') return null
      const scroll = parseScrollPoint(raw.scroll)
      if (scroll === null) return null
      if (raw.target !== undefined) {
        const target = parseTargetSummary(raw.target)
        if (target === null) return null
        return { ok: true, action: 'scroll', scroll, target }
      }
      return { ok: true, action: 'scroll', scroll }
    }
  }
}

function parseAnnotationsResult(raw: UnknownRecord): AnnotationsCommandResult | null {
  if (!hasKeys(raw, ['count', 'items'], ['truncated'])) return null
  if (!isIntegerInRange(raw.count, 0, LIMITS.maxItems)) return null
  if (!Array.isArray(raw.items) || raw.items.length !== raw.count || raw.items.length > LIMITS.maxItems) return null
  if (raw.truncated !== undefined && typeof raw.truncated !== 'boolean') return null
  const items: Array<AnnotationSummary | PendingSelection> = []
  for (const entry of raw.items) {
    if (isRecord(entry) && 'rect' in entry) {
      const pending = parsePendingSelection(entry)
      if (pending === null) return null
      items.push(pending)
    } else {
      const summary = parseAnnotationSummary(entry)
      if (summary === null) return null
      items.push(summary)
    }
  }
  return raw.truncated === undefined ? { count: raw.count, items } : { count: raw.count, items, truncated: raw.truncated }
}

export function parseCommandResult(name: BridgeCommandName, raw: unknown): CommandResult | null {
  if (!(BRIDGE_COMMAND_NAMES as readonly string[]).includes(name) || !isRecord(raw)) return null
  switch (name) {
    case 'navigate': {
      if (!hasKeys(raw, ['page', 'ready', 'loading'])) return null
      const page = parsePageState(raw.page)
      if (page === null || typeof raw.ready !== 'boolean' || typeof raw.loading !== 'boolean') return null
      return { page, ready: raw.ready, loading: raw.loading } satisfies NavigateCommandResult
    }
    case 'snapshot': {
      if (!hasKeys(raw, ['page', 'elements', 'elementsTruncated', 'annotations'], ['text'])) return null
      const page = parsePageState(raw.page)
      const elements = parseSnapshotElements(raw.elements, LIMITS.maxSnapshotElements)
      if (page === null || elements === null || typeof raw.elementsTruncated !== 'boolean') return null
      if (!Array.isArray(raw.annotations) || raw.annotations.length > LIMITS.maxItems) return null
      const annotations: AnnotationSummary[] = []
      for (const entry of raw.annotations) {
        const summary = parseAnnotationSummary(entry)
        if (summary === null) return null
        annotations.push(summary)
      }
      const output: SnapshotCommandResult = {
        page,
        elements,
        elementsTruncated: raw.elementsTruncated,
        annotations,
      }
      if (raw.text !== undefined) {
        if (!isText(raw.text, LIMITS.maxSnapshotTextLength, true)) return null
        output.text = raw.text
      }
      return output
    }
    case 'annotate': {
      if (!hasKeys(raw, ['selection', 'pendingCount'])) return null
      const selection = parsePendingSelection(raw.selection)
      if (selection === null || !isIntegerInRange(raw.pendingCount, 1, LIMITS.maxItems)) return null
      return { selection, pendingCount: raw.pendingCount } satisfies AnnotateCommandResult
    }
    case 'annotations':
      return parseAnnotationsResult(raw)
    case 'click': {
      if (!hasKeys(raw, ['target', 'via', 'page'])) return null
      const target = parseTargetSummary(raw.target)
      const page = parsePageState(raw.page)
      if (target === null || page === null || (raw.via !== 'native' && raw.via !== 'dom')) return null
      return { target, via: raw.via, page } satisfies ClickCommandResult
    }
    case 'type': {
      if (!hasKeys(raw, ['target', 'insertedLength', 'submitted', 'page'])) return null
      const target = parseTargetSummary(raw.target)
      const page = parsePageState(raw.page)
      if (target === null || page === null) return null
      if (!isIntegerInRange(raw.insertedLength, 0, LIMITS.maxTypeTextLength) || typeof raw.submitted !== 'boolean') {
        return null
      }
      return {
        target,
        insertedLength: raw.insertedLength,
        submitted: raw.submitted,
        page,
      } satisfies TypeCommandResult
    }
    case 'press_key': {
      if (!hasKeys(raw, ['key', 'via', 'page'])) return null
      const page = parsePageState(raw.page)
      if (!isPressKey(raw.key) || page === null || (raw.via !== 'native' && raw.via !== 'dom')) return null
      return { key: raw.key, via: raw.via, page } satisfies PressKeyCommandResult
    }
    case 'scroll': {
      if (!hasKeys(raw, ['scroll', 'page'], ['target'])) return null
      const scroll = parseScrollPoint(raw.scroll)
      const page = parsePageState(raw.page)
      if (scroll === null || page === null) return null
      if (raw.target !== undefined) {
        const target = parseTargetSummary(raw.target)
        if (target === null) return null
        return { scroll, target, page } satisfies ScrollCommandResult
      }
      return { scroll, page } satisfies ScrollCommandResult
    }
  }
}
