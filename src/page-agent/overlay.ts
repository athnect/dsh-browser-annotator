import { LIMITS, type AgentTool, type SelectionMark, type VisualMark } from '../shared/contract'

interface ViewportRect {
  x: number
  y: number
  width: number
  height: number
}

const SVG_NS = ['http', '://www.w3.org/2000/svg'].join('')
const FONT_FAMILY = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
const ACCENT = '#2563eb'
const ACCENT_LIGHT = '#60a5fa'
const ACCENT_SOFT = 'rgba(37, 99, 235, 0.12)'
const ACCENT_FAINT = 'rgba(37, 99, 235, 0.06)'
const INK = '#111827'

export interface OverlayCallbacks {
  onCommentCommit?: (order: number, comment: string) => void
}

function marksSignatureOf(marks: readonly SelectionMark[]): string {
  return marks
    .map((mark) =>
      [
        mark.order,
        mark.scope,
        mark.rect.x,
        mark.rect.y,
        mark.rect.width,
        mark.rect.height,
        mark.comment ?? '',
      ].join(':'),
    )
    .join('|')
}

function makeDiv(document: Document): HTMLElement {
  return document.createElement('div')
}

function addSvg<K extends keyof SVGElementTagNameMap>(
  document: Document,
  parent: SVGElement,
  tag: K,
  attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, tag) as SVGElementTagNameMap[K]
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value))
  parent.appendChild(element)
  return element
}

function wrapLabel(text: string): string[] {
  const words = text.split(/\s+/).filter((word) => word !== '')
  if (words.length === 0) return []
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current === '' ? word : `${current} ${word}`
    if (candidate.length <= 32 || current === '') {
      if (word.length > 32 && current === '') {
        for (let index = 0; index < word.length && lines.length < 4; index += 32) {
          lines.push(word.slice(index, index + 32))
        }
        continue
      }
      current = candidate
      continue
    }
    lines.push(current)
    current = word
    if (lines.length >= 4) break
  }
  if (current !== '' && lines.length < 4) lines.push(current)
  return lines.slice(0, 4)
}

export class Overlay {
  readonly host: HTMLElement
  private readonly onCommentCommit: ((order: number, comment: string) => void) | undefined
  private readonly visualLayer: SVGSVGElement
  private readonly marksLayer: HTMLElement
  private readonly shieldLayer: HTMLElement
  private readonly shields: HTMLElement[] = []
  private readonly highlight: HTMLElement
  private readonly badge: HTMLElement
  private readonly hoverLayer: HTMLElement
  private textInput: HTMLInputElement | null = null
  private marks: SelectionMark[] = []
  private knownOrders = new Set<number>()
  private editingOrder: number | null = null
  private editDraft = ''
  private editingTextarea: HTMLTextAreaElement | null = null
  private readonly editButtons = new Map<number, HTMLButtonElement>()
  private commentUiElements: HTMLElement[] = []
  private marksSignature = ''

  constructor(document: Document, callbacks: OverlayCallbacks = {}) {
    this.onCommentCommit = callbacks.onCommentCommit
    this.host = makeDiv(document)
    this.host.setAttribute('data-dsh-browser-annotator', '')
    this.host.setAttribute('data-mark-count', '0')
    this.host.setAttribute('data-visual-count', '0')
    this.host.setAttribute('aria-hidden', 'true')
    this.host.style.position = 'absolute'
    this.host.style.top = '0'
    this.host.style.left = '0'
    this.host.style.width = '0'
    this.host.style.height = '0'
    this.host.style.zIndex = '2147483647'
    this.host.style.pointerEvents = 'none'
    this.host.style.display = 'block'

    const shadow = this.host.attachShadow({ mode: 'closed' })

    this.visualLayer = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement
    this.visualLayer.setAttribute('aria-hidden', 'true')
    this.visualLayer.style.position = 'absolute'
    this.visualLayer.style.top = '0'
    this.visualLayer.style.left = '0'
    this.visualLayer.style.width = '1px'
    this.visualLayer.style.height = '1px'
    this.visualLayer.style.overflow = 'visible'
    this.visualLayer.style.pointerEvents = 'none'

    this.marksLayer = makeDiv(document)
    this.marksLayer.style.position = 'absolute'
    this.marksLayer.style.top = '0'
    this.marksLayer.style.left = '0'
    this.marksLayer.style.width = '0'
    this.marksLayer.style.height = '0'
    this.marksLayer.style.pointerEvents = 'none'

    this.hoverLayer = makeDiv(document)
    this.hoverLayer.style.position = 'fixed'
    this.hoverLayer.style.top = '0'
    this.hoverLayer.style.left = '0'
    this.hoverLayer.style.width = '100vw'
    this.hoverLayer.style.height = '100vh'
    this.hoverLayer.style.pointerEvents = 'none'

    this.shieldLayer = makeDiv(document)
    this.shieldLayer.style.position = 'fixed'
    this.shieldLayer.style.top = '0'
    this.shieldLayer.style.left = '0'
    this.shieldLayer.style.width = '0'
    this.shieldLayer.style.height = '0'
    this.shieldLayer.style.pointerEvents = 'none'

    this.highlight = makeDiv(document)
    this.highlight.style.position = 'fixed'
    this.highlight.style.boxSizing = 'border-box'
    this.highlight.style.borderWidth = '2px'
    this.highlight.style.borderStyle = 'solid'
    this.highlight.style.borderColor = ACCENT
    this.highlight.style.backgroundColor = ACCENT_SOFT
    this.highlight.style.borderRadius = '4px'
    this.highlight.style.boxShadow = '0 0 0 1px rgba(255, 255, 255, 0.75)'
    this.highlight.style.pointerEvents = 'none'
    this.highlight.style.display = 'none'

    this.badge = makeDiv(document)
    this.badge.style.position = 'fixed'
    this.badge.style.maxWidth = '320px'
    this.badge.style.overflow = 'hidden'
    this.badge.style.textOverflow = 'ellipsis'
    this.badge.style.whiteSpace = 'nowrap'
    this.badge.style.padding = '4px 8px'
    this.badge.style.borderRadius = '6px'
    this.badge.style.backgroundColor = INK
    this.badge.style.color = '#ffffff'
    this.badge.style.fontFamily = FONT_FAMILY
    this.badge.style.fontSize = '12px'
    this.badge.style.lineHeight = '16px'
    this.badge.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.25)'
    this.badge.style.pointerEvents = 'none'
    this.badge.style.display = 'none'

    this.hoverLayer.append(this.shieldLayer, this.highlight, this.badge)
    shadow.append(this.visualLayer, this.marksLayer, this.hoverLayer)
    ;(document.documentElement ?? document.body).appendChild(this.host)
  }

  setMode(mode: AgentTool | null): void {
    this.hideHover()
    if (mode === null) this.setShields([])
  }

  showHover(rect: ViewportRect, label: string, dashed = false): void {
    this.highlight.style.left = `${rect.x}px`
    this.highlight.style.top = `${rect.y}px`
    this.highlight.style.width = `${Math.max(1, rect.width)}px`
    this.highlight.style.height = `${Math.max(1, rect.height)}px`
    this.highlight.style.borderStyle = dashed ? 'dashed' : 'solid'
    this.highlight.style.backgroundColor = dashed ? ACCENT_FAINT : ACCENT_SOFT
    this.highlight.style.display = 'block'

    const viewportWidth = Math.max(0, window.innerWidth)
    const viewportHeight = Math.max(0, window.innerHeight)
    const left = Math.min(Math.max(8, rect.x), Math.max(8, viewportWidth - 280))
    const above = rect.y - 28
    const top = above >= 8 ? above : Math.min(Math.max(8, rect.y + rect.height + 6), Math.max(8, viewportHeight - 30))
    this.badge.textContent = label
    this.badge.style.left = `${left}px`
    this.badge.style.top = `${top}px`
    this.badge.style.display = label === '' ? 'none' : 'block'
  }

  hideHover(): void {
    this.highlight.style.display = 'none'
    this.badge.style.display = 'none'
  }

  setShields(rects: readonly ViewportRect[]): void {
    this.shieldLayer.replaceChildren()
    this.shields.length = 0
    for (const rect of rects) {
      if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y)) continue
      if (!Number.isFinite(rect.width) || !Number.isFinite(rect.height)) continue
      if (rect.width <= 0 || rect.height <= 0) continue
      const shield = makeDiv(this.host.ownerDocument)
      shield.style.position = 'fixed'
      shield.style.left = `${rect.x}px`
      shield.style.top = `${rect.y}px`
      shield.style.width = `${rect.width}px`
      shield.style.height = `${rect.height}px`
      shield.style.background = 'transparent'
      shield.style.pointerEvents = 'auto'
      shield.style.cursor = 'crosshair'
      this.shieldLayer.appendChild(shield)
      this.shields.push(shield)
    }
  }

  setShieldsInteractive(interactive: boolean): void {
    for (const shield of this.shields) shield.style.pointerEvents = interactive ? 'auto' : 'none'
  }

  setMarks(marks: readonly SelectionMark[]): void {
    const normalized: SelectionMark[] = []
    for (const mark of marks) {
      if (!Number.isFinite(mark.order) || !Number.isFinite(mark.rect.width) || !Number.isFinite(mark.rect.height)) continue
      if (!Number.isFinite(mark.rect.x) || !Number.isFinite(mark.rect.y)) continue
      if (mark.rect.width < 0 || mark.rect.height < 0) continue
      normalized.push({
        ...mark,
        comment: typeof mark.comment === 'string' ? mark.comment.slice(0, LIMITS.maxCommentLength) : '',
      })
    }
    const signature = marksSignatureOf(normalized)
    if (signature === this.marksSignature) return
    const nextOrders = new Set(normalized.map((mark) => mark.order))
    const newOrders = normalized.filter((mark) => !this.knownOrders.has(mark.order))
    if (this.editingOrder !== null && !nextOrders.has(this.editingOrder)) {
      this.editingOrder = null
      this.editDraft = ''
    }
    this.marks = normalized
    this.knownOrders = nextOrders
    this.marksSignature = signature
    if (this.editingOrder === null && newOrders.length > 0) {
      const next = newOrders[newOrders.length - 1]!
      this.editingOrder = next.order
      this.editDraft = next.comment ?? ''
    }
    this.renderMarks()
  }

  private commentAnchor(mark: SelectionMark): { left: number; top: number } {
    const gap = 8
    const width = 248
    const scrollX = Number.isFinite(window.scrollX) ? window.scrollX : 0
    const viewWidth = Number.isFinite(window.innerWidth) ? window.innerWidth : 1024
    const viewportLeft = scrollX
    const viewportRight = scrollX + viewWidth
    const right = mark.rect.x + mark.rect.width + gap
    if (right + width <= viewportRight - 8) return { left: right, top: mark.rect.y }
    const leftCandidate = mark.rect.x - gap - width
    if (leftCandidate >= viewportLeft + 8) return { left: leftCandidate, top: mark.rect.y }
    return {
      left: Math.max(viewportLeft + 8, Math.min(mark.rect.x, viewportRight - width - 8)),
      top: mark.rect.y + mark.rect.height + gap,
    }
  }

  private renderCommentUi(mark: SelectionMark): void {
    const document = this.host.ownerDocument
    const anchor = this.commentAnchor(mark)
    const wrap = makeDiv(document)
    wrap.style.position = 'absolute'
    wrap.style.left = `${anchor.left}px`
    wrap.style.top = `${anchor.top}px`
    if (this.editingOrder === mark.order || (mark.comment ?? '') !== '') wrap.style.width = '248px'
    wrap.style.display = 'flex'
    wrap.style.alignItems = 'flex-start'
    wrap.style.gap = '4px'
    wrap.style.pointerEvents = 'auto'
    wrap.style.fontFamily = FONT_FAMILY
    wrap.style.zIndex = '1'

    if (this.editingOrder === mark.order) {
      const editor = makeDiv(document)
      editor.style.display = 'flex'
      editor.style.alignItems = 'flex-start'
      editor.style.gap = '4px'
      editor.style.width = '248px'
      editor.style.boxSizing = 'border-box'
      editor.style.padding = '6px'
      editor.style.border = `1px solid ${ACCENT}`
      editor.style.borderRadius = '10px'
      editor.style.backgroundColor = '#ffffff'
      editor.style.boxShadow = '0 6px 18px rgba(0, 0, 0, 0.25)'

      const textarea = document.createElement('textarea')
      textarea.value = this.editDraft
      textarea.rows = 2
      textarea.maxLength = LIMITS.maxCommentLength
      textarea.placeholder = 'Tell the agent what to change'
      textarea.setAttribute('aria-label', `Comment for selection ${mark.order}`)
      textarea.style.flex = '1 1 auto'
      textarea.style.minWidth = '0'
      textarea.style.width = '100%'
      textarea.style.margin = '0'
      textarea.style.padding = '2px'
      textarea.style.border = '0'
      textarea.style.outline = 'none'
      textarea.style.background = 'transparent'
      textarea.style.color = INK
      textarea.style.fontFamily = FONT_FAMILY
      textarea.style.fontSize = '13px'
      textarea.style.lineHeight = '1.35'
      textarea.style.maxHeight = '120px'
      textarea.style.overflowY = 'auto'
      textarea.style.boxSizing = 'border-box'
      textarea.style.resize = 'none'
      const autoSize = (): void => {
        textarea.style.height = 'auto'
        if (textarea.scrollHeight > 0) textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`
      }
      autoSize()
      textarea.addEventListener('input', () => {
        this.editDraft = textarea.value
        autoSize()
      })
      textarea.addEventListener('keydown', (event) => {
        if (event.isComposing) return
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          event.stopPropagation()
          this.commitCommentEdit()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          this.cancelCommentEdit()
        }
      })

      const save = document.createElement('button')
      save.type = 'button'
      save.setAttribute('aria-label', 'Save comment')
      save.title = 'Save comment'
      save.textContent = '✓'
      save.style.flex = 'none'
      save.style.width = '26px'
      save.style.height = '26px'
      save.style.padding = '0'
      save.style.border = '0'
      save.style.borderRadius = '50%'
      save.style.background = ACCENT
      save.style.color = '#ffffff'
      save.style.fontSize = '14px'
      save.style.lineHeight = '26px'
      save.style.cursor = 'pointer'
      save.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        this.commitCommentEdit()
      })
      editor.append(textarea, save)
      wrap.appendChild(editor)
      this.editingTextarea = textarea
    } else {
      const comment = mark.comment ?? ''
      if (comment !== '') {
        const chip = makeDiv(document)
        chip.textContent = comment
        chip.style.flex = '1 1 auto'
        chip.style.minWidth = '0'
        chip.style.maxHeight = '64px'
        chip.style.overflow = 'hidden'
        chip.style.padding = '6px 8px'
        chip.style.borderRadius = '8px'
        chip.style.background = INK
        chip.style.color = '#ffffff'
        chip.style.fontFamily = FONT_FAMILY
        chip.style.fontSize = '12px'
        chip.style.lineHeight = '1.4'
        chip.style.whiteSpace = 'pre-wrap'
        chip.style.wordBreak = 'break-word'
        chip.style.pointerEvents = 'none'
        chip.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.25)'
        wrap.appendChild(chip)
      }

      const edit = document.createElement('button')
      edit.type = 'button'
      edit.setAttribute('aria-label', 'Edit comment')
      edit.title = 'Edit comment'
      edit.style.flex = 'none'
      edit.style.width = '24px'
      edit.style.height = '24px'
      edit.style.padding = '0'
      edit.style.display = 'inline-flex'
      edit.style.alignItems = 'center'
      edit.style.justifyContent = 'center'
      edit.style.border = `1px solid ${ACCENT}`
      edit.style.borderRadius = '6px'
      edit.style.background = '#ffffff'
      edit.style.color = ACCENT
      edit.style.cursor = 'pointer'
      edit.style.boxShadow = '0 2px 6px rgba(0, 0, 0, 0.2)'
      const svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement
      svg.setAttribute('width', '13')
      svg.setAttribute('height', '13')
      svg.setAttribute('viewBox', '0 0 20 20')
      svg.setAttribute('fill', 'none')
      svg.setAttribute('aria-hidden', 'true')
      addSvg(document, svg, 'path', {
        d: 'm13.6 3.7 2.7 2.7-8.8 8.8-3.5.9.9-3.5z',
        stroke: 'currentColor',
        'stroke-width': '1.6',
        'stroke-linejoin': 'round',
      })
      edit.appendChild(svg)
      edit.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        this.beginCommentEdit(mark.order)
      })
      this.editButtons.set(mark.order, edit)
      wrap.appendChild(edit)
    }

    this.commentUiElements.push(wrap)
    this.marksLayer.appendChild(wrap)
  }

  private renderMarks(): void {
    const document = this.host.ownerDocument
    this.marksLayer.replaceChildren()
    this.commentUiElements = []
    this.editButtons.clear()
    this.editingTextarea = null
    let count = 0
    let commentCount = 0
    for (const mark of this.marks) {
      const box = makeDiv(this.host.ownerDocument)
      box.style.position = 'absolute'
      box.style.left = `${mark.rect.x}px`
      box.style.top = `${mark.rect.y}px`
      box.style.width = `${Math.max(1, mark.rect.width)}px`
      box.style.height = `${Math.max(1, mark.rect.height)}px`
      box.style.boxSizing = 'border-box'
      box.style.border = `2px ${mark.scope === 'region' ? 'dashed' : 'solid'} ${ACCENT}`
      box.style.borderRadius = '4px'
      box.style.backgroundColor = mark.scope === 'region' ? ACCENT_FAINT : ACCENT_SOFT
      box.style.boxShadow = '0 0 0 1px rgba(255, 255, 255, 0.7)'
      box.style.pointerEvents = 'none'

      const pin = makeDiv(this.host.ownerDocument)
      pin.textContent = String(mark.order)
      pin.style.position = 'absolute'
      pin.style.left = '-11px'
      pin.style.top = '-11px'
      pin.style.width = '22px'
      pin.style.height = '22px'
      pin.style.borderRadius = '50%'
      pin.style.backgroundColor = ACCENT
      pin.style.color = '#ffffff'
      pin.style.fontFamily = FONT_FAMILY
      pin.style.fontSize = '12px'
      pin.style.fontWeight = '600'
      pin.style.lineHeight = '22px'
      pin.style.textAlign = 'center'
      pin.style.boxShadow = '0 1px 4px rgba(0, 0, 0, 0.35)'
      pin.style.pointerEvents = 'none'
      box.appendChild(pin)

      this.marksLayer.appendChild(box)
      count += 1
      if ((mark.comment ?? '') !== '') commentCount += 1
      this.renderCommentUi(mark)
    }
    this.host.setAttribute('data-mark-count', String(count))
    this.host.setAttribute('data-comment-count', String(commentCount))
    this.host.setAttribute('data-comment-editing', this.editingOrder === null ? '' : String(this.editingOrder))
    const focused = this.editingTextarea as HTMLTextAreaElement | null
    focused?.focus({ preventScroll: true })
  }

  beginCommentEdit(order: number): void {
    const mark = this.marks.find((entry) => entry.order === order)
    if (mark === undefined) return
    if (this.editingOrder !== null && this.editingOrder !== order) this.commitCommentEdit()
    this.editingOrder = order
    this.editDraft = mark.comment ?? ''
    this.renderMarks()
  }

  commitCommentEdit(): void {
    if (this.editingOrder === null) return
    const order = this.editingOrder
    const comment = this.editDraft.trim().slice(0, LIMITS.maxCommentLength)
    this.editingOrder = null
    this.editDraft = ''
    this.marks = this.marks.map((mark) => (mark.order === order ? { ...mark, comment } : mark))
    this.marksSignature = marksSignatureOf(this.marks)
    this.renderMarks()
    this.onCommentCommit?.(order, comment)
    this.editButtons.get(order)?.focus({ preventScroll: true })
  }

  cancelCommentEdit(): void {
    if (this.editingOrder === null) return
    const order = this.editingOrder
    this.editingOrder = null
    this.editDraft = ''
    this.renderMarks()
    this.editButtons.get(order)?.focus({ preventScroll: true })
  }

  isEditingComment(): boolean {
    return this.editingOrder !== null
  }

  hasMarks(): boolean {
    return this.marks.length > 0
  }

  isCommentUiPoint(clientX: number, clientY: number): boolean {
    for (const element of this.commentUiElements) {
      const rect = element.getBoundingClientRect()
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) return true
    }
    return false
  }

  clearMarks(): void {
    this.setMarks([])
  }

  setVisualMarks(marks: readonly VisualMark[]): void {
    const document = this.host.ownerDocument
    this.visualLayer.replaceChildren()
    let count = 0
    for (const mark of marks) {
      if (mark.kind === 'stroke') {
        const points = mark.points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
        if (points.length === 0) continue
        const stable = points.length === 1 ? [points[0]!, { x: points[0]!.x + 0.1, y: points[0]!.y + 0.1 }] : points
        const coordinates = stable.map((point) => `${point.x},${point.y}`).join(' ')
        addSvg(document, this.visualLayer, 'polyline', {
          points: coordinates,
          fill: 'none',
          stroke: '#ffffff',
          'stroke-width': 6,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          opacity: 0.85,
        })
        addSvg(document, this.visualLayer, 'polyline', {
          points: coordinates,
          fill: 'none',
          stroke: ACCENT,
          'stroke-width': 3,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        })
      } else if (mark.kind === 'rect') {
        const { rect } = mark
        if (![rect.x, rect.y, rect.width, rect.height].every((value) => Number.isFinite(value))) continue
        const x = Math.min(rect.x, rect.x + rect.width)
        const y = Math.min(rect.y, rect.y + rect.height)
        const width = Math.abs(rect.width)
        const height = Math.abs(rect.height)
        addSvg(document, this.visualLayer, 'rect', {
          x,
          y,
          width,
          height,
          rx: 4,
          fill: 'none',
          stroke: '#ffffff',
          'stroke-width': 5,
          opacity: 0.85,
        })
        addSvg(document, this.visualLayer, 'rect', {
          x,
          y,
          width,
          height,
          rx: 4,
          fill: ACCENT_SOFT,
          stroke: ACCENT,
          'stroke-width': 2.5,
        })
      } else {
        const text = mark.text.trim()
        if (text === '' || !Number.isFinite(mark.x) || !Number.isFinite(mark.y)) continue
        const lines = wrapLabel(text)
        if (lines.length === 0) continue
        const width = Math.min(280, Math.max(48, Math.max(...lines.map((line) => line.length)) * 7.2 + 20))
        const height = lines.length * 17 + 12
        addSvg(document, this.visualLayer, 'rect', {
          x: mark.x,
          y: mark.y,
          width,
          height,
          rx: 8,
          fill: INK,
          'fill-opacity': 0.95,
          stroke: ACCENT_LIGHT,
          'stroke-width': 1.5,
        })
        const label = addSvg(document, this.visualLayer, 'text', {
          x: mark.x + 10,
          y: mark.y + 20,
          fill: '#ffffff',
          'font-family': FONT_FAMILY,
          'font-size': 13,
          'font-weight': 500,
        })
        lines.forEach((line, index) => {
          if (index === 0) {
            label.textContent = line
          } else {
            const span = addSvg(document, label, 'tspan', { x: mark.x + 10, dy: 17 })
            span.textContent = line
          }
        })
      }
      count += 1
    }
    this.host.setAttribute('data-visual-count', String(count))
  }

  openTextInput(clientX: number, clientY: number, maxLength: number): HTMLInputElement {
    this.closeTextInput()
    const document = this.host.ownerDocument
    const input = document.createElement('input')
    input.type = 'text'
    input.maxLength = maxLength
    input.setAttribute('aria-label', 'Annotation text')
    input.placeholder = 'Type a label and press Enter'
    input.style.position = 'fixed'
    input.style.left = `${Math.min(Math.max(8, clientX), Math.max(8, window.innerWidth - 220))}px`
    input.style.top = `${Math.min(Math.max(8, clientY + 10), Math.max(8, window.innerHeight - 42))}px`
    input.style.width = '208px'
    input.style.height = '32px'
    input.style.padding = '0 10px'
    input.style.border = `1px solid ${ACCENT_LIGHT}`
    input.style.borderRadius = '8px'
    input.style.background = INK
    input.style.color = '#ffffff'
    input.style.fontFamily = FONT_FAMILY
    input.style.fontSize = '13px'
    input.style.lineHeight = '30px'
    input.style.boxShadow = '0 6px 18px rgba(0, 0, 0, 0.35)'
    input.style.outline = 'none'
    input.style.pointerEvents = 'auto'
    this.hoverLayer.appendChild(input)
    this.textInput = input
    input.focus({ preventScroll: true })
    return input
  }

  closeTextInput(): void {
    if (this.textInput === null) return
    this.textInput.remove()
    this.textInput = null
  }

  dispose(): void {
    this.closeTextInput()
    this.host.remove()
  }
}
