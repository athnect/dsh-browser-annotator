import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import type { AgentApi, SelectionMark } from '../../src/shared/contract'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const agentSource = readFileSync(path.join(root, 'dist/page-agent.js'), 'utf8')
const fixture = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Marks Fixture</title></head>
  <body style="margin:0;padding:24px;height:2400px">
    <p id="top">Top of the page</p>
    <p style="margin-top:1800px">Bottom of the page</p>
  </body>
</html>`

type WindowWithAgent = Window & { __DSH_BROWSER_ANNOTATOR__: AgentApi }

async function openFixture(page: Page): Promise<void> {
  await page.route('https://annotator.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture }),
  )
  await page.goto('https://annotator.test/marks.html')
  await page.evaluate(agentSource)
}

async function markCount(page: Page): Promise<string | null> {
  return page.evaluate(
    () => document.querySelector('[data-dsh-browser-annotator]')?.getAttribute('data-mark-count') ?? null,
  )
}

test('draws marks from document coordinates and keeps them through scrolling', async ({ page }) => {
  await openFixture(page)
  const marks: SelectionMark[] = [
    { order: 2, scope: 'region', rect: { x: 80, y: 90, width: 120, height: 60 } },
    { order: 1, scope: 'element', rect: { x: 40, y: 40, width: 220, height: 48 } },
  ]
  await page.evaluate((input) => {
    ;(window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.setMarks(input)
  }, marks)
  expect(await markCount(page)).toBe('2')

  const before = await page.evaluate(() => {
    const host = document.querySelector('[data-dsh-browser-annotator]') as HTMLElement | null
    return { top: host?.getBoundingClientRect().top ?? null, scrollY: window.scrollY }
  })
  expect(before.scrollY).toBe(0)
  expect(before.top).toBe(0)

  await page.evaluate(() => window.scrollTo(0, 600))
  await page.waitForFunction(() => window.scrollY === 600)
  expect(await markCount(page)).toBe('2')
  const after = await page.evaluate(() => {
    const host = document.querySelector('[data-dsh-browser-annotator]') as HTMLElement | null
    return { top: host?.getBoundingClientRect().top ?? null, scrollY: window.scrollY }
  })
  expect(after.top).toBeLessThan(before.top as number)
  expect(after.top).toBeCloseTo(-600, 0)

  await page.evaluate(() => {
    ;(window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.clearMarks()
  })
  expect(await markCount(page)).toBe('0')
})
