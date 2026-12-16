import {
  AGENT_API_VERSION,
  AGENT_GLOBAL,
  LIMITS,
  PROTOCOL_VERSION,
  type AgentApi,
  type PageEvent,
  type PageInfo,
  type PickMode,
  type RawSelection,
  type Rect,
  type SelectionMark,
} from '../shared/contract'
import { Overlay } from './overlay'
import { describeElement, describeRegion, labelForElement } from './snapshot'
import { redactSecrets } from '../shared/redact'
import { parseAgentRunCommand } from '../shared/tools'
import { createToolSurface } from './tools'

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
    title: redactSecrets(document.title).slice(0, LIMITS.maxPageTitleLength),
    viewport: {
      width: Math.max(1, finiteOr(window.innerWidth, 1)),
      height: Math.max(1, finiteOr(window.innerHeight, 1)),
      dpr: Math.max(0.1, finiteOr(window.devicePixelRatio, 1)),
    },
  }
}

function hitTest(x: number, y: number, overlay: Overlay): Element | null {
  overlay.setShieldsInteractive(false)
  let element: Element | null
  try {
    element = document.elementFromPoint(x, y)
    while (element !== null && element.shadowRoot !== null) {
      const inner = element.shadowRoot.elementFromPoint(x, y)
      if (inner === null || inner === element) break
      element = inner
    }
  } finally {
    overlay.setShieldsInteractive(true)
  }
  if (element === null) return null
  const closedHost = closedShadowHost(element)
  if (closedHost !== null) element = closedHost
  if (element === overlay.host || overlay.host.contains(element)) return null
  return element
}

function closedShadowHost(element: Element): Element | null {
  let current: Node = element
  for (let depth = 0; depth < 16; depth += 1) {
    const root = current.getRootNode()
    if (!(root instanceof ShadowRoot)) return null
    if (root.mode === 'closed') return root.host
    current = root.host
  }
  return null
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
  const toolSurface = createToolSurface({ overlay, pageInfo, toViewportRect, toDocumentRect })
  const queue: PageEvent[] = []
  const disposers: Array<() => void> = []
  let armed = false
  let mode: PickMode | null = null
  let drag: DragState | null = null
  let lastPointer: Point | null = null
  let hoverFrame = 0
  let shieldFrame = 0
  let hoveredElement: Element | null = null
  let hoveredLabel = ''
  let iframeObserver: MutationObserver | null = null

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

  function resetHoverCache(): void {
    hoveredElement = null
    hoveredLabel = ''
  }

  function cancelHoverFrame(): void {
    if (hoverFrame !== 0) {
      window.cancelAnimationFrame(hoverFrame)
      hoverFrame = 0
    }
  }

  function hoverLabel(element: Element): string {
    if (element === hoveredElement) return hoveredLabel
    hoveredElement = element
    hoveredLabel = labelForElement(element)
    return hoveredLabel
  }

  function refreshHover(): void {
    if (!armed) return
    if (mode !== 'element' || lastPointer === null) {
      overlay.hideHover()
      return
    }
    const element = hitTest(lastPointer.x, lastPointer.y, overlay)
    if (element === null) {
      overlay.hideHover()
      return
    }
    overlay.showHover(toViewportRect(element.getBoundingClientRect()), hoverLabel(element))
  }

  function scheduleHover(): void {
    if (hoverFrame !== 0) return
    hoverFrame = window.requestAnimationFrame(() => {
      hoverFrame = 0
      refreshHover()
    })
  }

  function iframeRects(): Rect[] {
    const rects: Rect[] = []
    for (const frame of Array.from(document.querySelectorAll('iframe, frame'))) {
      const rect = toViewportRect(frame.getBoundingClientRect())
      if (rect.width > 0 && rect.height > 0) rects.push(rect)
    }
    return rects
  }

  function syncIframeShields(): void {
    if (!armed) {
      overlay.setShields([])
      return
    }
    overlay.setShields(iframeRects())
  }

  function scheduleShieldSync(): void {
    if (!armed || shieldFrame !== 0) return
    shieldFrame = window.requestAnimationFrame(() => {
      shieldFrame = 0
      if (armed) syncIframeShields()
    })
  }

  function stopShieldTracking(): void {
    if (iframeObserver !== null) {
      iframeObserver.disconnect()
      iframeObserver = null
    }
    if (shieldFrame !== 0) {
      window.cancelAnimationFrame(shieldFrame)
      shieldFrame = 0
    }
    overlay.setShields([])
  }

  function startShieldTracking(): void {
    syncIframeShields()
    if (iframeObserver !== null || typeof MutationObserver === 'undefined') return
    const target = document.documentElement ?? document.body
    if (target === null) return
    iframeObserver = new MutationObserver(() => {
      if (armed) scheduleShieldSync()
    })
    iframeObserver.observe(target, { childList: true, subtree: true })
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
    cancelHoverFrame()
    resetHoverCache()
    stopShieldTracking()
    overlay.setMode(null)
  }

  function stop(emitCancel: boolean): void {
    if (!armed) return
    pauseForCapture()
    if (emitCancel) emit({ v: PROTOCOL_VERSION, type: 'cancel' })
  }

  function arm(nextMode: PickMode): boolean {
    if (nextMode !== 'element' && nextMode !== 'region') return false
    if (!armed) queue.length = 0
    armed = true
    mode = nextMode
    drag = null
    lastPointer = null
    resetHoverCache()
    overlay.setMode(nextMode)
    startShieldTracking()
    return true
  }

  function disarm(): void {
    pauseForCapture()
  }

  function emitElementPick(element: Element): void {
    const rect = toViewportRect(element.getBoundingClientRect())
    const captured = describeElement(element)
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
      region: describeRegion(rect),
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
    suppress(event)
    if (mode === 'region') {
      if (drag === null) return
      drag.current = pointerPoint(event)
      updateRegionPreview()
      scheduleShieldSync()
      return
    }
    lastPointer = { x: event.clientX, y: event.clientY }
    scheduleHover()
    scheduleShieldSync()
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
    const element = hitTest(event.clientX, event.clientY, overlay)
    if (element !== null) emitElementPick(element)
    scheduleHover()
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
    if (drag !== null) {
      drag = null
      overlay.hideHover()
      return
    }
    stop(true)
  }

  const onScrollOrResize = (): void => {
    if (!armed) return
    scheduleShieldSync()
    if (mode === 'region') {
      if (drag !== null) updateRegionPreview()
      return
    }
    scheduleHover()
  }

  const onBlur = (): void => {
    drag = null
    lastPointer = null
    cancelHoverFrame()
    resetHoverCache()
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
    if (armed) syncIframeShields()
    const payload = JSON.stringify(queue)
    queue.length = 0
    return payload
  }

  function cleanup(): void {
    for (const dispose of disposers.splice(0)) dispose()
    pauseForCapture()
    cancelHoverFrame()
    toolSurface.clearRefs()
    overlay.dispose()
    queue.length = 0
    if (globalScope[AGENT_GLOBAL] === api) delete globalScope[AGENT_GLOBAL]
  }

  const api: InternalAgentApi = {
    version: AGENT_API_VERSION,
    arm,
    disarm,
    isArmed: () => armed,
    setMarks,
    clearMarks,
    drain,
    run: (commandJson: string): string => {
      if (typeof commandJson !== 'string' || commandJson.length > LIMITS.maxAgentRunLength) {
        return JSON.stringify({
          ok: false,
          error: { code: 'invalid-command', message: 'The browser command is invalid.' },
        })
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(commandJson)
      } catch {
        return JSON.stringify({
          ok: false,
          error: { code: 'invalid-command', message: 'The browser command is invalid.' },
        })
      }
      const command = parseAgentRunCommand(parsed)
      if (command === null) {
        return JSON.stringify({
          ok: false,
          error: { code: 'invalid-command', message: 'The browser command is invalid.' },
        })
      }
      return JSON.stringify(toolSurface.run(command))
    },
    dispose: cleanup,
  }
  globalScope[AGENT_GLOBAL] = api
  return api
}
