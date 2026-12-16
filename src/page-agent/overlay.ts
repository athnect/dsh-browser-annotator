import type { PickMode, SelectionMark } from '../shared/contract'

interface ViewportRect {
  x: number
  y: number
  width: number
  height: number
}

const FONT_FAMILY = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
const ACCENT = '#2563eb'
const ACCENT_SOFT = 'rgba(37, 99, 235, 0.12)'
const ACCENT_FAINT = 'rgba(37, 99, 235, 0.06)'
const INK = '#111827'

function makeDiv(document: Document): HTMLElement {
  return document.createElement('div')
}

export class Overlay {
  readonly host: HTMLElement
  private readonly marksLayer: HTMLElement
  private readonly shieldLayer: HTMLElement
  private readonly shields: HTMLElement[] = []
  private readonly highlight: HTMLElement
  private readonly badge: HTMLElement
  private readonly pill: HTMLElement

  constructor(document: Document) {
    this.host = makeDiv(document)
    this.host.setAttribute('data-dsh-browser-annotator', '')
    this.host.setAttribute('data-mark-count', '0')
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

    this.marksLayer = makeDiv(document)
    this.marksLayer.style.position = 'absolute'
    this.marksLayer.style.top = '0'
    this.marksLayer.style.left = '0'
    this.marksLayer.style.width = '0'
    this.marksLayer.style.height = '0'
    this.marksLayer.style.pointerEvents = 'none'

    const hoverLayer = makeDiv(document)
    hoverLayer.style.position = 'fixed'
    hoverLayer.style.top = '0'
    hoverLayer.style.left = '0'
    hoverLayer.style.width = '100vw'
    hoverLayer.style.height = '100vh'
    hoverLayer.style.pointerEvents = 'none'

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

    this.pill = makeDiv(document)
    this.pill.style.position = 'fixed'
    this.pill.style.top = '14px'
    this.pill.style.left = '50%'
    this.pill.style.transform = 'translateX(-50%)'
    this.pill.style.maxWidth = '90vw'
    this.pill.style.overflow = 'hidden'
    this.pill.style.textOverflow = 'ellipsis'
    this.pill.style.whiteSpace = 'nowrap'
    this.pill.style.padding = '8px 14px'
    this.pill.style.borderRadius = '999px'
    this.pill.style.backgroundColor = INK
    this.pill.style.color = '#ffffff'
    this.pill.style.fontFamily = FONT_FAMILY
    this.pill.style.fontSize = '12px'
    this.pill.style.lineHeight = '16px'
    this.pill.style.boxShadow = '0 4px 14px rgba(0, 0, 0, 0.25)'
    this.pill.style.pointerEvents = 'none'
    this.pill.style.display = 'none'

    hoverLayer.append(this.shieldLayer, this.highlight, this.badge, this.pill)
    shadow.append(this.marksLayer, hoverLayer)
    ;(document.documentElement ?? document.body).appendChild(this.host)
  }

  setMode(mode: PickMode | null): void {
    this.hideHover()
    if (mode === null) {
      this.pill.style.display = 'none'
      this.setShields([])
      return
    }
    this.pill.textContent =
      mode === 'element' ? 'Picking element - click to select; Esc to cancel' : 'Picking region - drag to select; Esc to cancel'
    this.pill.style.display = 'block'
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

  dispose(): void {
    this.host.remove()
  }
}
