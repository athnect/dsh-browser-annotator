import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import type { AgentApi, PageEvent, SelectionMark } from '../../src/shared/contract'
import { parseAgentDrain } from '../../src/shared/validate'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const agentSource = readFileSync(path.join(root, 'dist/page-agent.js'), 'utf8')

type WindowWithAgent = Window & ClickWindow & {
  __DSH_BROWSER_ANNOTATOR__: AgentApi
}

interface ClickWindow {
  __orderClicks: number
  __headingClicks: number
}

async function openFixture(page: Page): Promise<void> {
  const body = readFileSync(path.join(root, 'tests/fixtures/picking.html'), 'utf8')
  await page.route('https://annotator.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body }),
  )
  await page.goto('https://annotator.test/picking.html')
  await page.evaluate(agentSource)
}

async function setMarks(page: Page, marks: readonly SelectionMark[]): Promise<void> {
  await page.evaluate((input) => {
    ;(window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.setMarks(input)
  }, marks)
}

async function drain(page: Page): Promise<PageEvent[]> {
  const raw = await page.evaluate(() => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.drain())
  const parsed = parseAgentDrain(raw)
  expect(parsed.dropped).toBe(0)
  return parsed.events
}

async function hostAttr(page: Page, name: string): Promise<string> {
  return page.evaluate((attribute) => {
    return document.querySelector('[data-dsh-browser-annotator]')?.getAttribute(attribute) ?? ''
  }, name)
}

function mark(comment = ''): SelectionMark {
  return { order: 1, scope: 'element', rect: { x: 100, y: 100, width: 120, height: 40 }, comment }
}

test('opens the comment editor beside a new mark and commits with Enter', async ({ page }) => {
  await openFixture(page)
  await setMarks(page, [mark()])

  expect(await hostAttr(page, 'data-mark-count')).toBe('1')
  expect(await hostAttr(page, 'data-comment-editing')).toBe('1')

  await page.keyboard.type('Make it blue')
  await page.keyboard.press('Enter')

  expect(await hostAttr(page, 'data-comment-editing')).toBe('')
  expect(await hostAttr(page, 'data-comment-count')).toBe('1')
  expect(await drain(page)).toEqual([
    { v: 1, type: 'comment', order: 1, comment: 'Make it blue' },
  ])
})

test('reopens the editor with the saved comment from the edit button', async ({ page }) => {
  await openFixture(page)
  await setMarks(page, [mark()])
  await page.keyboard.type('First note')
  await page.keyboard.press('Enter')
  expect(await drain(page)).toHaveLength(1)

  await page.keyboard.press('Enter')
  expect(await hostAttr(page, 'data-comment-editing')).toBe('1')

  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
  await page.keyboard.type('Second note')
  await page.keyboard.press('Enter')

  expect(await drain(page)).toEqual([
    { v: 1, type: 'comment', order: 1, comment: 'Second note' },
  ])
})

test('keeps a newline from Shift+Enter inside the comment', async ({ page }) => {
  await openFixture(page)
  await setMarks(page, [mark()])
  await page.keyboard.type('Line one')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('Line two')
  await page.keyboard.press('Enter')

  expect(await drain(page)).toEqual([
    { v: 1, type: 'comment', order: 1, comment: 'Line one\nLine two' },
  ])
})

test('commits the open comment before a click picks another element', async ({ page }) => {
  await openFixture(page)
  await page.evaluate(() => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.arm('element'))
  await setMarks(page, [mark()])
  await page.keyboard.type('First note')

  const box = await page.locator('#order-button').boundingBox()
  expect(box).not.toBeNull()
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)

  const events = await drain(page)
  expect(events[0]).toEqual({ v: 1, type: 'comment', order: 1, comment: 'First note' })
  expect(events).toHaveLength(2)
  expect(events[1]).toMatchObject({ type: 'pick', selection: { scope: 'element' } })
  expect(await page.evaluate(() => (window as unknown as WindowWithAgent).__orderClicks)).toBe(0)
})

test('an identical setMarks keeps the open editor focused and does not reopen a saved one', async ({ page }) => {
  await openFixture(page)
  await setMarks(page, [mark()])
  await page.keyboard.type('Make')
  await setMarks(page, [mark()])
  expect(await hostAttr(page, 'data-comment-editing')).toBe('1')

  await page.keyboard.type(' it blue')
  await page.keyboard.press('Enter')
  expect(await drain(page)).toEqual([
    { v: 1, type: 'comment', order: 1, comment: 'Make it blue' },
  ])
  await setMarks(page, [mark('Make it blue')])
  expect(await hostAttr(page, 'data-comment-editing')).toBe('')
})

test('clearMarks resets comment state so a fresh order reopens the editor', async ({ page }) => {
  await openFixture(page)
  await setMarks(page, [mark()])
  await page.keyboard.type('First')
  await page.keyboard.press('Enter')
  await drain(page)

  await page.evaluate(() => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.clearMarks())
  expect(await hostAttr(page, 'data-mark-count')).toBe('0')
  expect(await hostAttr(page, 'data-comment-count')).toBe('0')
  expect(await hostAttr(page, 'data-comment-editing')).toBe('')

  await setMarks(page, [mark()])
  expect(await hostAttr(page, 'data-comment-editing')).toBe('1')
})

test('a new selection opens its own comment editor after the previous comment is saved', async ({ page }) => {
  await openFixture(page)
  await setMarks(page, [mark()])
  await page.keyboard.type('First')
  await page.keyboard.press('Enter')
  await drain(page)

  await setMarks(page, [mark('First'), { ...mark(), order: 2, rect: { x: 100, y: 200, width: 100, height: 30 } }])
  expect(await hostAttr(page, 'data-comment-editing')).toBe('2')

  await page.keyboard.type('Second')
  await page.keyboard.press('Enter')
  expect(await drain(page)).toEqual([
    { v: 1, type: 'comment', order: 2, comment: 'Second' },
  ])
})

test('keeps a committed comment event when the page agent is armed again', async ({ page }) => {
  await openFixture(page)
  await setMarks(page, [mark()])
  await page.keyboard.type('Persist me')
  await page.keyboard.press('Enter')
  await page.evaluate(() => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.arm('element'))

  expect(await drain(page)).toEqual([
    { v: 1, type: 'comment', order: 1, comment: 'Persist me' },
  ])
})

test('commits the open comment before the pencil opens another selection editor', async ({ page }) => {
  await openFixture(page)
  await setMarks(page, [mark()])
  await page.keyboard.type('Draft for one')
  await setMarks(page, [
    mark(),
    { ...mark(), order: 2, comment: 'Second saved', rect: { x: 100, y: 220, width: 100, height: 30 } },
  ])
  expect(await hostAttr(page, 'data-comment-editing')).toBe('1')

  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')

  expect(await hostAttr(page, 'data-comment-editing')).toBe('2')
  expect(await drain(page)).toEqual([
    { v: 1, type: 'comment', order: 1, comment: 'Draft for one' },
  ])
})

test('Escape while disarmed emits cancel only when feedback is marked open', async ({ page }) => {
  await openFixture(page)
  await setMarks(page, [mark()])
  await page.keyboard.press('Escape')
  expect(await drain(page)).toEqual([])

  await page.evaluate(() =>
    (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.setFeedbackOpen(true),
  )
  await page.keyboard.press('Escape')
  expect(await drain(page)).toEqual([{ v: 1, type: 'cancel' }])
})
