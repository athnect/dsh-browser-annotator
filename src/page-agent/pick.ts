import {
  AGENT_GLOBAL,
  LIMITS,
  PROTOCOL_VERSION,
  type AgentApi,
  type ElementMetadata,
  type PageEvent,
  type PageInfo,
  type PickMode,
  type RawSelection,
  type Rect,
  type RegionMetadata,
  type SelectionMark,
} from '../shared/contract'
import { Overlay } from './overlay'

interface Point {
  x: number
  y: number
}

interface DragState {
  start: Point
  current: Point
}

interface InternalAgentApi extends AgentApi {
  dispose(): void
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  }
}

function toViewportRect(rect: DOMRect): Rect {
  return {
    x: finiteOr(rect.x, 0),
    y: finiteOr(rect.y, 0),
    width: Math.max(0, finiteOr(rect.width, 0)),
    height: Math.max(0, finiteOr(rect.height, 0)),
  }
}

function toDocumentRect(rect: Rect): Rect {
  return {
    x: rect.x + finiteOr(window.scrollX, 0),
    y: rect.y + finiteOr(window.scrollY, 0),
    width: rect.width,
    height: rect.height,
  }
}

function pageInfo(): PageInfo {
  return {
    url: window.location.href,
    title: document.title.slice(0, LIMITS.maxPageTitleLength),
    viewport: {
      width: Math.max(1, finiteOr(window.innerWidth, 1)),
      height: Math.max(1, finiteOr(window.innerHeight, 1)),
      dpr: Math.max(0.1, finiteOr(window.devicePixelRatio, 1)),
    },
  }
}

function hitTest(x: number, y: number, host: HTMLElement): Element | null {
  let element = document.elementFromPoint(x, y)
  while (element !== null && element.shadowRoot !== null) {
    const inner = element.shadowRoot.elementFromPoint(x, y)
    if (inner === null || inner === element) break
    element = inner
  }
  if (element === null || element === host || host.contains(element)) return null
  return element
}

function captureElement(element: Element): { element: ElementMetadata; label: string } {
  const tag = (element.tagName || 'element').toLowerCase()
  const ariaLabel = element.getAttribute('aria-label')?.trim() ?? ''
  const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim()
  const name = (ariaLabel || text).slice(0, 120)
  const metadata: ElementMetadata = { tag, locators: [] }
  if (name !== '') metadata.name = name
  const label = (name === '' ? tag : `${tag} "${name}"`).slice(0, LIMITS.maxLabelLength)
  return { element: metadata, label }
}

function captureRegion(_rect: Rect): RegionMetadata {
  return {}
}

function sanitizeMarks(value: unknown): SelectionMark[] {
  if (!Array.isArray(value)) return []
  const marks: SelectionMark[] = []
  for (const entry of value.slice(0, LIMITS.maxItems)) {
    if (entry === null || typeof entry !== 'object') continue
    const candidate = entry as { order?: unknown; scope?: unknown; rect?: unknown }
    if (typeof candidate.order !== 'number' || !Number.isFinite(candidate.order) || candidate.order < 0) continue
    if (candidate.scope !== 'element' && candidate.scope !== 'region') continue
    if (candidate.rect === null || typeof candidate.rect !== 'object') continue
    const rect = candidate.rect as { x?: unknown; y?: unknown; width?: unknown; height?: unknown }
    const numbers = [rect.x, rect.y, rect.width, rect.height]
    if (!numbers.every((number) => typeof number === 'number' && Number.isFinite(number))) continue
    if ((rect.width as number) < 0 || (rect.height as number) < 0) continue
    marks.push({
      order: Math.round(candidate.order),
      scope: candidate.scope,
      rect: {
        x: rect.x as number,
        y: rect.y as number,
        width: rect.width as number,
        height: rect.height as number,
      },
    })
  }
  return marks
}

export function installAgent(): InternalAgentApi {
  const globalScope = window as unknown as Record<string, unknown>
  const previous = globalScope[AGENT_GLOBAL] as { dispose?: () => void } | undefined
  if (typeof previous?.dispose === 'function') {
    try {
      previous.dispose()
    } catch {
      // A stale page agent must never prevent a fresh installation.
    }
  }
  for (const host of Array.from(document.querySelectorAll('[data-dsh-browser-annotator]'))) host.remove()

  const overlay = new Overlay(document)
  const queue: PageEvent[] = []
  const disposers: Array<() => void> = []
  let armed = false
  let mode: PickMode | null = null
  let drag: DragState | null = null
  let lastPointer: Point | null = null

  function emit(event: PageEvent): void {
    if (queue.length >= LIMITS.maxQueuedEvents) queue.shift()
    queue.push(event)
  }

  function suppress(event: Event): void {
    if (event.cancelable) event.preventDefault()
    event.stopPropagation()
    event.stopImmediatePropagation()
  }

  function pointerPoint(event: PointerEvent): Point {
    return {
      x: clamp(finiteOr(event.clientX, 0), 0, Math.max(0, window.innerWidth)),
      y: clamp(finiteOr(event.clientY, 0), 0, Math.max(0, window.innerHeight)),
    }
  }

  function refreshHover(): void {
    if (!armed) return
    if (mode !== 'element' || lastPointer === null) {
      overlay.hideHover()
      return
    }
    const element = hitTest(lastPointer.x, lastPointer.y, overlay.host)
    if (element === null) {
      overlay.hideHover()
      return
    }
    const captured = captureElement(element)
    overlay.showHover(toViewportRect(element.getBoundingClientRect()), captured.label)
  }

  function updateRegionPreview(): void {
    if (drag === null) {
      overlay.hideHover()
      return
    }
    const rect = rectFromPoints(drag.start, drag.current)
    overlay.showHover(rect, `Region ${Math.round(rect.width)}x${Math.round(rect.height)}`, true)
  }

  function pauseForCapture(): void {
    armed = false
    mode = null
    drag = null
    lastPointer = null
    overlay.setMode(null)
  }

  function stop(emitCancel: boolean): void {
    if (!armed) return
    pauseForCapture()
    if (emitCancel) emit({ v: PROTOCOL_VERSION, type: 'cancel' })
  }

  function arm(nextMode: PickMode): boolean {
    if (nextMode !== 'element' && nextMode !== 'region') return false
    armed = true
    mode = nextMode
    drag = null
    lastPointer = null
    overlay.setMode(nextMode)
    return true
  }

  function disarm(): void {
    pauseForCapture()
  }

  function emitElementPick(element: Element): void {
    const rect = toViewportRect(element.getBoundingClientRect())
    const captured = captureElement(element)
    const selection: RawSelection = {
      scope: 'element',
      rect,
      documentRect: toDocumentRect(rect),
      page: pageInfo(),
      element: captured.element,
      label: captured.label,
    }
    emit({ v: PROTOCOL_VERSION, type: 'pick', selection })
  }

  function emitRegionPick(rect: Rect): void {
    const selection: RawSelection = {
      scope: 'region',
      rect,
      documentRect: toDocumentRect(rect),
      page: pageInfo(),
      region: captureRegion(rect),
      label: `Region ${Math.round(rect.width)}x${Math.round(rect.height)}`,
    }
    emit({ v: PROTOCOL_VERSION, type: 'pick', selection })
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (!armed) return
    suppress(event)
    if (event.button !== 0) return
    if (mode === 'region') {
      const point = pointerPoint(event)
      drag = { start: point, current: point }
      updateRegionPreview()
    } else {
      lastPointer = { x: event.clientX, y: event.clientY }
      refreshHover()
    }
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (!armed) return
    if (mode === 'region') {
      if (drag === null) return
      drag.current = pointerPoint(event)
      if (event.cancelable) event.preventDefault()
      updateRegionPreview()
      return
    }
    lastPointer = { x: event.clientX, y: event.clientY }
    refreshHover()
  }

  const onPointerUp = (event: PointerEvent): void => {
    if (!armed) return
    suppress(event)
    if (event.button !== 0 && event.pointerType !== 'touch') return

    if (mode === 'region') {
      const finished = drag
      drag = null
      overlay.hideHover()
      if (finished !== null) {
        const rect = rectFromPoints(finished.start, pointerPoint(event))
        if (rect.width >= 4 && rect.height >= 4) emitRegionPick(rect)
      }
      return
    }

    lastPointer = { x: event.clientX, y: event.clientY }
    const element = hitTest(event.clientX, event.clientY, overlay.host)
    if (element !== null) emitElementPick(element)
    refreshHover()
  }

  const onPointerCancel = (): void => {
    if (!armed) return
    drag = null
    overlay.hideHover()
  }

  const onSuppressOnly = (event: Event): void => {
    if (armed) suppress(event)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!armed || event.key !== 'Escape') return
    suppress(event)
    stop(true)
  }

  const onScrollOrResize = (): void => {
    if (!armed) return
    if (mode === 'region') {
      if (drag !== null) updateRegionPreview()
      return
    }
    refreshHover()
  }

  const onBlur = (): void => {
    drag = null
    lastPointer = null
    if (armed) overlay.hideHover()
  }

  function addDisposer(dispose: () => void): void {
    disposers.push(dispose)
  }

  function listen<K extends keyof WindowEventMap>(
    type: K,
    handler: (event: WindowEventMap[K]) => void,
    options: AddEventListenerOptions,
  ): void {
    window.addEventListener(type, handler as EventListener, options)
    addDisposer(() => window.removeEventListener(type, handler as EventListener, options))
  }

  listen('pointerdown', onPointerDown, { capture: true, passive: false })
  listen('pointermove', onPointerMove, { capture: true, passive: false })
  listen('pointerup', onPointerUp, { capture: true, passive: false })
  listen('pointercancel', onPointerCancel, { capture: true, passive: false })
  listen('mousedown', onSuppressOnly, { capture: true, passive: false })
  listen('mouseup', onSuppressOnly, { capture: true, passive: false })
  listen('click', onSuppressOnly, { capture: true, passive: false })
  listen('auxclick', onSuppressOnly, { capture: true, passive: false })
  listen('dblclick', onSuppressOnly, { capture: true, passive: false })
  listen('contextmenu', onSuppressOnly, { capture: true, passive: false })
  listen('submit', onSuppressOnly, { capture: true, passive: false })
  listen('keydown', onKeyDown, { capture: true, passive: false })
  listen('scroll', onScrollOrResize, { capture: true, passive: true })
  listen('resize', onScrollOrResize, { capture: true, passive: true })
  listen('blur', onBlur, { capture: true })

  function setMarks(value: readonly SelectionMark[]): void {
    overlay.setMarks(sanitizeMarks(value))
  }

  function clearMarks(): void {
    overlay.clearMarks()
  }

  function drain(): string {
    const payload = JSON.stringify(queue)
    queue.length = 0
    return payload
  }

  function cleanup(): void {
    for (const dispose of disposers.splice(0)) dispose()
    pauseForCapture()
    overlay.dispose()
    queue.length = 0
    if (globalScope[AGENT_GLOBAL] === api) delete globalScope[AGENT_GLOBAL]
  }

  const api: InternalAgentApi = {
    version: PROTOCOL_VERSION,
    arm,
    disarm,
    isArmed: () => armed,
    setMarks,
    clearMarks,
    drain,
    dispose: cleanup,
  }
  globalScope[AGENT_GLOBAL] = api
  return api
}

export function describeCapturedElement(element: Element): { element: ElementMetadata; label: string } {
  return captureElement(element)
}

export function describeCapturedRegion(rect: Rect): RegionMetadata {
  return captureRegion(rect)
}
