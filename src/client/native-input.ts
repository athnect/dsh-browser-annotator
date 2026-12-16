import { PRESS_KEYS, type PressKey } from '../shared/tools'
import type { WebviewElement, WebviewInputEvent, WebviewKeyboardInputEvent } from './dsh-types'

export type { WebviewInputEvent } from './dsh-types'

export interface InputPoint {
  x: number
  y: number
}

const MAX_COORDINATE = 100_000

const ELECTRON_KEY_CODES: Record<PressKey, string> = {
  Enter: 'Enter',
  Escape: 'Escape',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Space: 'Space',
}

export function hasNativeInput(view: WebviewElement): boolean {
  return typeof view.sendInputEvent === 'function' && typeof view.insertText === 'function'
}

function validatePoint(point: InputPoint): { x: number; y: number } {
  if (
    typeof point !== 'object' ||
    point === null ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    point.x < 0 ||
    point.y < 0 ||
    point.x > MAX_COORDINATE ||
    point.y > MAX_COORDINATE
  ) {
    throw new RangeError('Input coordinates must be finite and within the viewport.')
  }
  return { x: Math.round(point.x), y: Math.round(point.y) }
}

export function clickInputEvents(point: InputPoint): WebviewInputEvent[] {
  const { x, y } = validatePoint(point)
  return [
    { type: 'mouseMove', x, y },
    { type: 'mouseDown', x, y, button: 'left', clickCount: 1 },
    { type: 'mouseUp', x, y, button: 'left', clickCount: 1 },
  ]
}

export function keyDownUpEvents(key: PressKey): WebviewInputEvent[] {
  if (!(PRESS_KEYS as readonly string[]).includes(key)) {
    throw new RangeError('That key is not supported for native input.')
  }
  const keyCode = ELECTRON_KEY_CODES[key]
  const events: WebviewKeyboardInputEvent[] = [
    { type: 'keyDown', keyCode },
  ]
  if (key === 'Enter') events.push({ type: 'char', keyCode: '\r' })
  else if (key === 'Space') events.push({ type: 'char', keyCode: ' ' })
  events.push({ type: 'keyUp', keyCode })
  return events
}
