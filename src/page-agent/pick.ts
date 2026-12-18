import {
  AGENT_API_VERSION,
  AGENT_GLOBAL,
  LIMITS,
  PROTOCOL_VERSION,
  type AgentApi,
  type AgentTool,
  type PageEvent,
  type PageInfo,
  type PickMode,
  type RawSelection,
  type Rect,
  type SelectionMark,
  type VisualMark,
  type VisualPoint,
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

interface VisualDragState {
  kind: 'pen' | 'rect'
  start: VisualPoint
  current: VisualPoint
  points: VisualPoint[]
}

interface TextEditingState {
  input: HTMLInputElement
  x: number
  y: number
  closed: boolean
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

function toDocumentPoint(point: Point): VisualPoint {
  return {
    x: point.x + finiteOr(window.scrollX, 0),
    y: point.y + finiteOr(window.scrollY, 0),
  }
}

function clampTextPosition(point: VisualPoint): VisualPoint {
  const maxX = Math.max(0, finiteOr(window.scrollX, 0) + window.innerWidth - 260)
  const maxY = Math.max(0, finiteOr(window.scrollY, 0) + window.innerHeight - 48)
  return { x: Math.min(Math.max(0, point.x), maxX), y: Math.min(Math.max(0, point.y), maxY) }
}

function isVisualTool(tool: AgentTool): tool is 'pen' | 'rect' | 'text' {
  return tool === 'pen' || tool === 'rect' || tool === 'text'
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
    const candidate = entry as { order?: unknown; scope?: unknown; rect?: unknown; comment?: unknown }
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
      comment: typeof candidate.comment === 'string' ? candidate.comment.slice(0, LIMITS.maxCommentLength) : '',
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

  const overlay = new Overlay(document, {
    onCommentCommit: (order, comment) => {
      emit({ v: PROTOCOL_VERSION, type: 'comment', order, comment })
    },
  })
  const toolSurface = createToolSurface({ overlay, pageInfo, toViewportRect, toDocumentRect })
  const queue: PageEvent[] = []
  const disposers: Array<() => void> = []
  let armed = false
  let feedbackOpen = false
  let mode: AgentTool | null = null
  let drag: DragState | null = null
  let dragMoved = false
  let visualDrag: VisualDragState | null = null
  let activeVisual: VisualMark | null = null
  const visualMarks: VisualMark[] = []
  let textEditing: TextEditingState | null = null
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

  function documentPoint(event: PointerEvent): VisualPoint {
    return toDocumentPoint(pointerPoint(event))
  }

  function visualLimitReached(): boolean {
    return visualMarks.length >= LIMITS.maxVisualMarks
  }

  function emitVisualCap(): void {
    emit({ v: PROTOCOL_VERSION, type: 'error', message: 'Annotation limit reached.' })
  }

  function emitVisualCount(): void {
    emit({ v: PROTOCOL_VERSION, type: 'visual', count: visualMarks.length })
  }

  function renderVisuals(): void {
    overlay.setVisualMarks(activeVisual === null ? visualMarks : [...visualMarks, activeVisual])
  }

  function finishTextEditing(state: TextEditingState, commit: boolean): void {
    if (state.closed) return
    state.closed = true
    if (textEditing === state) textEditing = null
    const value = state.input.value.replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxVisualTextLength)
    overlay.closeTextInput()
    if (armed) overlay.setShieldsInteractive(true)
    if (!commit || value === '') return
    if (visualLimitReached()) {
      emitVisualCap()
      return
    }
    const position = clampTextPosition({ x: state.x, y: state.y })
    visualMarks.push({ kind: 'text', x: position.x, y: position.y, text: value })
    emitVisualCount()
    renderVisuals()
  }

  function openTextEditor(event: PointerEvent): void {
    if (visualLimitReached()) {
      emitVisualCap()
      return
    }
    const point = documentPoint(event)
    const input = overlay.openTextInput(event.clientX, event.clientY, LIMITS.maxVisualTextLength)
    const state: TextEditingState = { input, x: point.x, y: point.y, closed: false }
    textEditing = state
    overlay.setShieldsInteractive(false)
    input.addEventListener('blur', () => {
      if (textEditing === state) finishTextEditing(state, true)
    })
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
    if (mode !== 'element' || lastPointer === null || dragMoved) return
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
    if (textEditing !== null) finishTextEditing(textEditing, false)
    visualDrag = null
    activeVisual = null
    armed = false
    mode = null
    drag = null
    dragMoved = false
    lastPointer = null
    cancelHoverFrame()
    resetHoverCache()
    stopShieldTracking()
    overlay.setMode(null)
    renderVisuals()
  }

  function stop(emitCancel: boolean): void {
    if (!armed) return
    pauseForCapture()
    if (emitCancel) emit({ v: PROTOCOL_VERSION, type: 'cancel' })
  }

  function arm(nextMode: AgentTool): boolean {
    if (
      nextMode !== 'element' &&
      nextMode !== 'region' &&
      nextMode !== 'pen' &&
      nextMode !== 'rect' &&
      nextMode !== 'text'
    ) {
      return false
    }
    if (textEditing !== null) finishTextEditing(textEditing, false)
    if (!armed) {
      for (let index = queue.length - 1; index >= 0; index -= 1) {
        if (queue[index]?.type !== 'comment') queue.splice(index, 1)
      }
    }
    armed = true
    mode = nextMode
    drag = null
    dragMoved = false
    visualDrag = null
    activeVisual = null
    lastPointer = null
    resetHoverCache()
    overlay.setMode(nextMode)
    startShieldTracking()
    renderVisuals()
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
    if (overlay.isCommentUiPoint(event.clientX, event.clientY)) return
    if (overlay.isEditingComment()) overlay.commitCommentEdit()
    if (textEditing !== null) {
      if (event.target === overlay.host) return
      finishTextEditing(textEditing, true)
      suppress(event)
      return
    }
    suppress(event)
    if (event.button !== 0) return
    if (mode === 'pen' || mode === 'rect') {
      if (visualLimitReached()) {
        emitVisualCap()
        return
      }
      const point = documentPoint(event)
      visualDrag = { kind: mode, start: point, current: point, points: [point] }
      activeVisual =
        mode === 'pen'
          ? { kind: 'stroke', points: [point] }
          : { kind: 'rect', rect: { x: point.x, y: point.y, width: 0, height: 0 } }
      renderVisuals()
      return
    }
    if (mode === 'text') {
      openTextEditor(event)
      return
    }
    if (mode === 'region') {
      const point = pointerPoint(event)
      drag = { start: point, current: point }
      updateRegionPreview()
    } else {
      const point = pointerPoint(event)
      drag = { start: point, current: point }
      dragMoved = false
      lastPointer = point
      refreshHover()
    }
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (!armed) return
    if (textEditing !== null) return
    if (overlay.isCommentUiPoint(event.clientX, event.clientY)) {
      overlay.hideHover()
      return
    }
    suppress(event)
    if (visualDrag !== null) {
      const point = documentPoint(event)
      visualDrag.current = point
      if (visualDrag.kind === 'pen') {
        const last = visualDrag.points[visualDrag.points.length - 1]!
        if (
          visualDrag.points.length < LIMITS.maxStrokePoints &&
          Math.hypot(point.x - last.x, point.y - last.y) >= 2
        ) {
          visualDrag.points.push(point)
        }
        activeVisual = { kind: 'stroke', points: visualDrag.points.slice() }
      } else {
        activeVisual = { kind: 'rect', rect: rectFromPoints(visualDrag.start, point) }
      }
      renderVisuals()
      return
    }
    if (mode === 'pen' || mode === 'rect' || mode === 'text') return
    if (mode === 'region') {
      if (drag === null) return
      drag.current = pointerPoint(event)
      updateRegionPreview()
      scheduleShieldSync()
      return
    }
    const point = pointerPoint(event)
    if (drag !== null) {
      drag.current = point
      if (!dragMoved && Math.hypot(point.x - drag.start.x, point.y - drag.start.y) >= 6) dragMoved = true
      if (dragMoved) {
        const rect = rectFromPoints(drag.start, point)
        overlay.showHover(rect, `Region ${Math.round(rect.width)}x${Math.round(rect.height)}`, true)
        scheduleShieldSync()
        return
      }
    }
    lastPointer = point
    scheduleHover()
    scheduleShieldSync()
  }

  const onPointerUp = (event: PointerEvent): void => {
    if (!armed) return
    if (overlay.isCommentUiPoint(event.clientX, event.clientY)) return
    if (textEditing !== null) return
    suppress(event)
    if (event.button !== 0 && event.pointerType !== 'touch') return
    if (visualDrag !== null) {
      const finished = visualDrag
      visualDrag = null
      activeVisual = null
      if (finished.kind === 'pen') {
        const point = documentPoint(event)
        const last = finished.points[finished.points.length - 1]!
        if (
          finished.points.length < LIMITS.maxStrokePoints &&
          Math.hypot(point.x - last.x, point.y - last.y) >= 1
        ) {
          finished.points.push(point)
        }
        visualMarks.push({ kind: 'stroke', points: finished.points })
        emitVisualCount()
      } else {
        const rect = rectFromPoints(finished.start, documentPoint(event))
        if (rect.width >= 4 && rect.height >= 4) {
          visualMarks.push({ kind: 'rect', rect })
          emitVisualCount()
        }
      }
      renderVisuals()
      return
    }
    if (mode === 'pen' || mode === 'rect' || mode === 'text') return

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

    const point = pointerPoint(event)
    if (drag !== null && dragMoved) {
      const finished = drag
      drag = null
      dragMoved = false
      overlay.hideHover()
      const rect = rectFromPoints(finished.start, point)
      if (rect.width >= 4 && rect.height >= 4) emitRegionPick(rect)
      scheduleHover()
      return
    }
    drag = null
    dragMoved = false
    lastPointer = point
    const element = hitTest(event.clientX, event.clientY, overlay)
    if (element !== null) emitElementPick(element)
    scheduleHover()
  }

  const onPointerCancel = (): void => {
    if (!armed) return
    if (visualDrag !== null) {
      visualDrag = null
      activeVisual = null
      renderVisuals()
      return
    }
    drag = null
    dragMoved = false
    overlay.hideHover()
  }

  const onSuppressOnly = (event: Event): void => {
    const point = event as MouseEvent
    if (typeof point.clientX === 'number' && typeof point.clientY === 'number' && overlay.isCommentUiPoint(point.clientX, point.clientY)) {
      return
    }
    if (textEditing !== null && event.target === overlay.host) return
    if (armed) suppress(event)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (overlay.isEditingComment()) return
    if (textEditing !== null) {
      if (event.key === 'Escape') {
        suppress(event)
        finishTextEditing(textEditing, false)
        return
      }
      if (event.key === 'Enter') {
        suppress(event)
        finishTextEditing(textEditing, true)
        return
      }
      return
    }
    if (event.key !== 'Escape') return
    if (!armed) {
      if (feedbackOpen) {
        suppress(event)
        emit({ v: PROTOCOL_VERSION, type: 'cancel' })
      }
      return
    }
    suppress(event)
    if (visualDrag !== null) {
      visualDrag = null
      activeVisual = null
      renderVisuals()
      return
    }
    if (drag !== null) {
      drag = null
      dragMoved = false
      overlay.hideHover()
      return
    }
    stop(true)
  }

  const onScrollOrResize = (): void => {
    if (!armed) return
    scheduleShieldSync()
    if (visualDrag !== null) {
      renderVisuals()
      return
    }
    if (mode === 'region') {
      if (drag !== null) updateRegionPreview()
      return
    }
    if (mode === 'element') {
      if (drag !== null && dragMoved) updateRegionPreview()
      else scheduleHover()
      return
    }
    scheduleHover()
  }

  const onBlur = (): void => {
    if (visualDrag !== null) {
      visualDrag = null
      activeVisual = null
      renderVisuals()
    }
    drag = null
    dragMoved = false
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

  function clearVisual(): void {
    if (textEditing !== null) finishTextEditing(textEditing, false)
    visualMarks.length = 0
    visualDrag = null
    activeVisual = null
    renderVisuals()
    emitVisualCount()
  }

  function visualCount(): number {
    return visualMarks.length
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
    if (textEditing !== null) finishTextEditing(textEditing, false)
    visualMarks.length = 0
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
    clearVisual,
    visualCount,
    commitCommentEdit: () => overlay.commitCommentEdit(),
    setFeedbackOpen: (open: boolean) => {
      feedbackOpen = open
    },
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
