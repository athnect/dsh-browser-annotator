import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { LIMITS, type AgentApi, type AgentTool, type PageEvent, type SelectionMark } from '../../src/shared/contract'
import { parseAgentDrain } from '../../src/shared/validate'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const agentSource = readFileSync(path.join(root, 'dist/page-agent.js'), 'utf8')

type WindowWithAgent = Window & {
  __DSH_BROWSER_ANNOTATOR__: AgentApi
  __orderClicks: number
}

function fixture(name: string): string {
  return readFileSync(path.join(root, 'tests/fixtures', name), 'utf8')
}

async function openFixture(page: Page, name: string): Promise<void> {
  const body = fixture(name)
  await page.route('https://annotator.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body }),
  )
  await page.goto(`https://annotator.test/${name}`)
}

async function injectAgent(page: Page): Promise<void> {
  await page.evaluate(agentSource)
}

async function drain(page: Page): Promise<PageEvent[]> {
  const raw = await page.evaluate(() => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.drain())
  const parsed = parseAgentDrain(raw)
  expect(parsed.dropped).toBe(0)
  return parsed.events
}

async function arm(page: Page, mode: AgentTool): Promise<boolean> {
  return page.evaluate(
    (requested) => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.arm(requested),
    mode,
  )
}

async function isArmed(page: Page): Promise<boolean> {
  return page.evaluate(() => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.isArmed())
}

test('injects one closed-shadow overlay host and is idempotent', async ({ page }) => {
  await openFixture(page, 'picking.html')
  await injectAgent(page)
  await injectAgent(page)

  const state = await page.evaluate(() => {
    const hosts = document.querySelectorAll('[data-dsh-browser-annotator]')
    const host = hosts[0] as HTMLElement | undefined
    return {
      count: hosts.length,
      closed: host !== undefined && host.shadowRoot === null,
      pointerEvents: host === undefined ? null : getComputedStyle(host).pointerEvents,
    }
  })
  expect(state).toEqual({ count: 1, closed: true, pointerEvents: 'none' })
})

test('picks an element, suppresses its click, stays armed, and cancels with Escape', async ({ page }) => {
  await openFixture(page, 'picking.html')
  await injectAgent(page)
  expect(await drain(page)).toEqual([])

  const box = await page.locator('#order-button').boundingBox()
  expect(box).not.toBeNull()
  expect(await arm(page, 'element')).toBe(true)
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)

  const events = await drain(page)
  expect(events).toHaveLength(1)
  const event = events[0]
  expect(event).toMatchObject({
    v: 1,
    type: 'pick',
    selection: {
      scope: 'element',
      page: {
        url: 'https://annotator.test/picking.html',
        title: 'Annotator Picking Fixture',
        viewport: { width: 1280, height: 900 },
      },
      element: { tag: 'button' },
    },
  })
  if (event.type !== 'pick') throw new Error('expected a pick event')
  expect(event.selection.rect.width).toBeGreaterThan(0)
  expect(event.selection.rect.height).toBeGreaterThan(0)
  expect(event.selection.documentRect.width).toBeGreaterThan(0)
  expect(event.selection.label.length).toBeGreaterThan(0)

  expect(await page.evaluate(() => (window as unknown as WindowWithAgent).__orderClicks)).toBe(0)
  expect(await isArmed(page)).toBe(true)
  expect(await drain(page)).toEqual([])

  await page.keyboard.press('Escape')
  expect(await drain(page)).toEqual([{ v: 1, type: 'cancel' }])
  expect(await isArmed(page)).toBe(false)
})

test('lets native page clicks through after annotation is disarmed', async ({ page }) => {
  await openFixture(page, 'picking.html')
  await injectAgent(page)
  expect(await arm(page, 'element')).toBe(true)
  await page.evaluate(() => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.disarm())
  expect(await isArmed(page)).toBe(false)

  const box = await page.locator('#order-button').boundingBox()
  expect(box).not.toBeNull()
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)
  expect(await page.evaluate(() => (window as unknown as WindowWithAgent).__orderClicks)).toBe(1)
})

test('discards stale queued picks when a new pick session arms', async ({ page }) => {
  await openFixture(page, 'picking.html')
  await injectAgent(page)
  const box = await page.locator('#order-button').boundingBox()
  expect(box).not.toBeNull()
  await arm(page, 'element')
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)
  // A pick waits in the queue while the UI is not polling.
  await page.evaluate(() => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.disarm())
  expect(await isArmed(page)).toBe(false)
  expect(await arm(page, 'region')).toBe(true)
  expect(await drain(page)).toEqual([])
})

test('drags a region pick and leaves page clicks suppressed', async ({ page }) => {
  await openFixture(page, 'picking.html')
  await injectAgent(page)

  const box = await page.locator('#region-target').boundingBox()
  expect(box).not.toBeNull()
  expect(await arm(page, 'region')).toBe(true)
  const startX = box!.x + 20
  const startY = box!.y + 20
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 180, startY + 100, { steps: 5 })
  await page.mouse.up()

  const events = await drain(page)
  expect(events).toHaveLength(1)
  const event = events[0]
  expect(event.type).toBe('pick')
  if (event.type !== 'pick') throw new Error('expected a pick event')
  expect(event.selection.scope).toBe('region')
  expect(event.selection.element).toBeUndefined()
  expect(event.selection.region).toBeDefined()
  expect(event.selection.rect.width).toBeGreaterThan(0)
  expect(event.selection.rect.height).toBeGreaterThan(0)
  expect(await isArmed(page)).toBe(true)
})

test('draws and clears marks through the versioned API', async ({ page }) => {
  await openFixture(page, 'picking.html')
  await injectAgent(page)
  const marks: SelectionMark[] = [
    { order: 2, scope: 'region', rect: { x: 80, y: 90, width: 120, height: 60 } },
    { order: 1, scope: 'element', rect: { x: 40, y: 40, width: 220, height: 48 } },
  ]
  await page.evaluate((input) => {
    ;(window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.setMarks(input)
  }, marks)
  expect(
    await page.evaluate(
      () => document.querySelector('[data-dsh-browser-annotator]')?.getAttribute('data-mark-count'),
    ),
  ).toBe('2')

  await page.evaluate(() => {
    ;(window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.clearMarks()
  })
  expect(
    await page.evaluate(
      () => document.querySelector('[data-dsh-browser-annotator]')?.getAttribute('data-mark-count'),
    ),
  ).toBe('0')
})

test('does not throw on malformed API input', async ({ page }) => {
  await openFixture(page, 'picking.html')
  await injectAgent(page)
  const state = await page.evaluate(() => {
    const api = (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__
    const result = { threw: false, armedAfterInvalid: true, drainType: '', markCount: '' }
    try {
      const invalidMode = api.arm('bogus' as AgentTool)
      result.armedAfterInvalid = invalidMode
      ;(api as unknown as { setMarks(value: unknown): void }).setMarks(null)
      ;(api as unknown as { setMarks(value: unknown): void }).setMarks([
        { order: 1, scope: 'element', rect: { x: Number.NaN, y: 0, width: 1, height: 1 } },
        { order: 'two', scope: 'region', rect: { x: 0, y: 0, width: 10, height: 10 } },
      ])
      result.markCount = document.querySelector('[data-dsh-browser-annotator]')?.getAttribute('data-mark-count') ?? ''
      result.drainType = typeof api.drain()
    } catch {
      result.threw = true
    }
    return result
  })
  expect(state).toEqual({ threw: false, armedAfterInvalid: false, drainType: 'string', markCount: '0' })
})

test('works on a page with a strict content security policy', async ({ page }) => {
  await openFixture(page, 'picking-csp.html')
  await injectAgent(page)
  const host = await page.evaluate(() => {
    const element = document.querySelector('[data-dsh-browser-annotator]') as HTMLElement | null
    return {
      count: document.querySelectorAll('[data-dsh-browser-annotator]').length,
      closed: element !== null && element.shadowRoot === null,
      pointerEvents: element === null ? null : getComputedStyle(element).pointerEvents,
    }
  })
  expect(host).toEqual({ count: 1, closed: true, pointerEvents: 'none' })

  const box = await page.locator('#csp-button').boundingBox()
  expect(box).not.toBeNull()
  expect(await arm(page, 'element')).toBe(true)
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)
  const events = await drain(page)
  expect(events).toHaveLength(1)
  expect(events[0]).toMatchObject({
    type: 'pick',
    selection: { scope: 'element', page: { title: 'Annotator CSP Fixture' } },
  })
})

test('Escape cancels an in-progress region drag before disarming', async ({ page }) => {
  await openFixture(page, 'picking.html')
  await injectAgent(page)
  expect(await arm(page, 'region')).toBe(true)
  const box = await page.locator('#region-target').boundingBox()
  expect(box).not.toBeNull()
  const startX = box!.x + 20
  const startY = box!.y + 20
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 100, startY + 60, { steps: 3 })
  await page.keyboard.press('Escape')
  expect(await isArmed(page)).toBe(true)
  expect(await drain(page)).toEqual([])
  await page.mouse.up()
  expect(await isArmed(page)).toBe(true)
  expect(await drain(page)).toEqual([])
  await page.keyboard.press('Escape')
  expect(await drain(page)).toEqual([{ v: 1, type: 'cancel' }])
  expect(await isArmed(page)).toBe(false)
})

test('pointer mode selects elements on click and regions on drag', async ({ page }) => {
  await openFixture(page, 'picking.html')
  await injectAgent(page)
  const box = await page.locator('#region-target').boundingBox()
  expect(box).not.toBeNull()
  expect(await arm(page, 'element')).toBe(true)

  const startX = box!.x + 20
  const startY = box!.y + 20
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 180, startY + 100, { steps: 5 })
  await page.mouse.up()
  const dragEvents = await drain(page)
  expect(dragEvents).toHaveLength(1)
  expect(dragEvents[0]).toMatchObject({ v: 1, type: 'pick', selection: { scope: 'region' } })

  const button = await page.locator('#order-button').boundingBox()
  expect(button).not.toBeNull()
  await page.mouse.click(button!.x + button!.width / 2, button!.y + button!.height / 2)
  const clickEvents = await drain(page)
  expect(clickEvents).toHaveLength(1)
  expect(clickEvents[0]).toMatchObject({ v: 1, type: 'pick', selection: { scope: 'element' } })
  expect(await page.evaluate(() => (window as unknown as WindowWithAgent).__orderClicks)).toBe(0)
})

test('draws pen strokes and rectangles, counts them, and clears visual marks', async ({ page }) => {
  await openFixture(page, 'picking.html')
  await injectAgent(page)
  expect(await arm(page, 'pen')).toBe(true)
  await page.mouse.move(60, 220)
  await page.mouse.down()
  await page.mouse.move(140, 260, { steps: 6 })
  await page.mouse.move(220, 230, { steps: 6 })
  await page.mouse.up()
  expect(await drain(page)).toEqual([{ v: 1, type: 'visual', count: 1 }])
  expect(
    await page.evaluate(
      () => document.querySelector('[data-dsh-browser-annotator]')?.getAttribute('data-visual-count'),
    ),
  ).toBe('1')

  expect(await arm(page, 'rect')).toBe(true)
  await page.mouse.move(300, 240)
  await page.mouse.down()
  await page.mouse.move(430, 330, { steps: 5 })
  await page.mouse.up()
  expect(await drain(page)).toEqual([{ v: 1, type: 'visual', count: 2 }])
  expect(
    await page.evaluate(
      () => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.visualCount(),
    ),
  ).toBe(2)

  await page.evaluate(() => {
    ;(window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.clearVisual()
  })
  expect(await drain(page)).toEqual([{ v: 1, type: 'visual', count: 0 }])
  expect(
    await page.evaluate(
      () => document.querySelector('[data-dsh-browser-annotator]')?.getAttribute('data-visual-count'),
    ),
  ).toBe('0')
  expect(await isArmed(page)).toBe(true)
})

test('places text labels with the text tool and cancels an empty editor', async ({ page }) => {
  await openFixture(page, 'picking.html')
  await injectAgent(page)
  expect(await arm(page, 'text')).toBe(true)
  await page.mouse.click(120, 220)
  await page.waitForTimeout(80)
  await page.keyboard.type('Make it blue')
  await page.keyboard.press('Enter')
  expect(await drain(page)).toEqual([{ v: 1, type: 'visual', count: 1 }])
  expect(
    await page.evaluate(
      () => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.visualCount(),
    ),
  ).toBe(1)

  await page.mouse.click(160, 300)
  await page.waitForTimeout(80)
  await page.keyboard.type('Discard me')
  await page.keyboard.press('Escape')
  expect(await drain(page)).toEqual([])
  expect(await isArmed(page)).toBe(true)
  await page.keyboard.press('Escape')
  expect(await drain(page)).toEqual([{ v: 1, type: 'cancel' }])
  expect(await isArmed(page)).toBe(false)
})

test('caps visual annotations at the shared limit', async ({ page }) => {
  await openFixture(page, 'picking.html')
  await injectAgent(page)
  expect(await arm(page, 'rect')).toBe(true)
  for (let index = 0; index < LIMITS.maxVisualMarks + 1; index += 1) {
    const x = 80 + (index % 6) * 20
    const y = 220 + Math.floor(index / 6) * 14
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 12, y + 8, { steps: 2 })
    await page.mouse.up()
  }
  const events = await drain(page)
  expect(events.filter((event) => event.type === 'visual')).toHaveLength(LIMITS.maxVisualMarks)
  expect(events[events.length - 1]).toEqual({ v: 1, type: 'error', message: 'Annotation limit reached.' })
  expect(
    await page.evaluate(
      () => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.visualCount(),
    ),
  ).toBe(LIMITS.maxVisualMarks)
})
