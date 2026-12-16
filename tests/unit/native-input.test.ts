import { describe, expect, it } from 'vitest'
import {
  clickInputEvents,
  hasNativeInput,
  keyDownUpEvents,
} from '../../src/client/native-input'
import type { WebviewElement } from '../../src/client/dsh-types'

function fakeView(methods: { sendInputEvent?: unknown; insertText?: unknown }): WebviewElement {
  return methods as unknown as WebviewElement
}

describe('native Browser input', () => {
  it('builds deterministic click events with rounded coordinates', () => {
    expect(clickInputEvents({ x: 10.4, y: 20.6 })).toEqual([
      { type: 'mouseMove', x: 10, y: 21 },
      { type: 'mouseDown', x: 10, y: 21, button: 'left', clickCount: 1 },
      { type: 'mouseUp', x: 10, y: 21, button: 'left', clickCount: 1 },
    ])
    expect(clickInputEvents({ x: 0, y: 0 })).toHaveLength(3)
    for (const point of [
      { x: Number.NaN, y: 1 },
      { x: Number.POSITIVE_INFINITY, y: 1 },
      { x: -1, y: 1 },
      { x: 1, y: -2 },
      { x: 200_000, y: 1 },
    ]) {
      expect(() => clickInputEvents(point)).toThrow(RangeError)
    }
  })

  it('maps every allowed key to Electron accelerator codes', () => {
    expect(keyDownUpEvents('Enter')).toEqual([
      { type: 'keyDown', keyCode: 'Enter' },
      { type: 'char', keyCode: '\r' },
      { type: 'keyUp', keyCode: 'Enter' },
    ])
    expect(keyDownUpEvents('Space')).toEqual([
      { type: 'keyDown', keyCode: 'Space' },
      { type: 'char', keyCode: ' ' },
      { type: 'keyUp', keyCode: 'Space' },
    ])
    expect(keyDownUpEvents('ArrowUp')).toEqual([
      { type: 'keyDown', keyCode: 'Up' },
      { type: 'keyUp', keyCode: 'Up' },
    ])
    expect(keyDownUpEvents('PageDown')).toEqual([
      { type: 'keyDown', keyCode: 'PageDown' },
      { type: 'keyUp', keyCode: 'PageDown' },
    ])
    expect(keyDownUpEvents('Backspace')).toEqual([
      { type: 'keyDown', keyCode: 'Backspace' },
      { type: 'keyUp', keyCode: 'Backspace' },
    ])
    expect(() => keyDownUpEvents('F1' as never)).toThrow(RangeError)
  })

  it('detects native input only when both events and text insertion are available', () => {
    expect(hasNativeInput(fakeView({ sendInputEvent: () => {}, insertText: () => {} }))).toBe(true)
    expect(hasNativeInput(fakeView({ sendInputEvent: () => {} }))).toBe(false)
    expect(hasNativeInput(fakeView({ insertText: () => {} }))).toBe(false)
    expect(hasNativeInput(fakeView({}))).toBe(false)
  })
})
