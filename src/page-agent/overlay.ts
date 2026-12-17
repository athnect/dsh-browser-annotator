import type { AgentTool, SelectionMark, VisualMark } from '../shared/contract'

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
  private readonly visualLayer: SVGSVGElement
  private readonly marksLayer: HTMLElement
  private readonly shieldLayer: HTMLElement
  private readonly shields: HTMLElement[] = []
  private readonly highlight: HTMLElement
  private readonly badge: HTMLElement
  private readonly hoverLayer: HTMLElement
  private textInput: HTMLInputElement | null = null

  constructor(document: Document) {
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
    this.marksLayer.replaceChildren()
    let count = 0
    for (const mark of marks) {
      if (!Number.isFinite(mark.order) || !Number.isFinite(mark.rect.width) || !Number.isFinite(mark.rect.height)) continue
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
    }
    this.host.setAttribute('data-mark-count', String(count))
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
