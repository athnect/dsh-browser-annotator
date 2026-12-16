export const PROTOCOL_VERSION = 1 as const

export const AGENT_GLOBAL = '__DSH_BROWSER_ANNOTATOR__'

export const LIMITS = {
  maxItems: 12,
  maxCommentLength: 2000,
  maxTextLength: 2000,
  maxDomLength: 2000,
  maxRegionTextLength: 1200,
  maxStyleEntries: 16,
  maxLocators: 6,
  maxContextLength: 48000,
  reducedTextLength: 400,
  maxUrlLength: 2048,
  maxPageTitleLength: 200,
  maxLabelLength: 400,
  maxLocatorValueLength: 400,
  maxStyleValueLength: 200,
  maxErrorLength: 500,
  maxTagLength: 64,
  maxIdLength: 200,
  maxRoleLength: 100,
  maxClasses: 12,
  maxClassNameLength: 100,
  maxShadowPathLength: 8,
  maxShadowPathEntryLength: 200,
  maxQueuedEvents: 32,
  maxDrainLength: 512_000,
} as const

export const LOCATOR_KINDS = ['testid', 'id', 'role', 'label', 'text', 'css'] as const

export const STYLE_ALLOWLIST = [
  'color',
  'background-color',
  'display',
  'position',
  'width',
  'height',
  'margin',
  'padding',
  'border',
  'border-radius',
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  'opacity',
  'z-index',
] as const

export type PickMode = 'element' | 'region'
export type Scope = PickMode
export type LocatorKind = (typeof LOCATOR_KINDS)[number]
export type StyleProperty = (typeof STYLE_ALLOWLIST)[number]

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Viewport {
  width: number
  height: number
  dpr: number
}

export interface LocatorCandidate {
  kind: LocatorKind
  value: string
  unique: boolean
}

export interface ElementMetadata {
  tag: string
  id?: string
  classes?: string[]
  role?: string
  name?: string
  text?: string
  domExcerpt?: string
  styles?: Partial<Record<StyleProperty, string>>
  locators: LocatorCandidate[]
  shadowPath?: string[]
}

export interface RegionMetadata {
  text?: string
}

export interface PageInfo {
  url: string
  title: string
  viewport: Viewport
}

export interface RawSelection {
  scope: Scope
  rect: Rect
  documentRect: Rect
  page: PageInfo
  element?: ElementMetadata
  region?: RegionMetadata
  label: string
}

export interface PendingSelection extends RawSelection {
  id: string
  order: number
  capturedAt: string
  comment: string
}

export interface SelectionMark {
  order: number
  scope: Scope
  rect: Rect
}

export type PageEvent =
  | { v: 1; type: 'ready' }
  | { v: 1; type: 'pick'; selection: RawSelection }
  | { v: 1; type: 'cancel' }
  | { v: 1; type: 'error'; message: string }

export interface AgentApi {
  readonly version: 1
  arm(mode: PickMode): boolean
  disarm(): void
  isArmed(): boolean
  setMarks(marks: readonly SelectionMark[]): void
  clearMarks(): void
  drain(): string
}
