import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import type { AgentApi, PageEvent, RawSelection, SelectionMark } from '../../src/shared/contract'
import { LIMITS, STYLE_ALLOWLIST } from '../../src/shared/contract'
import { parseAgentDrain } from '../../src/shared/validate'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const agentSource = readFileSync(path.join(root, 'dist/page-agent.js'), 'utf8')

type WindowWithAgent = Window & {
  __DSH_BROWSER_ANNOTATOR__: AgentApi
  __onclickRan: boolean
  __scriptToken: string
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

async function openFixture(page: Page, name: string): Promise<void> {
  const body = readFileSync(path.join(root, 'tests/fixtures', name), 'utf8')
  await page.route('https://annotator.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body }),
  )
  await page.goto(`https://annotator.test/${name}`)
}

async function injectAgent(page: Page): Promise<void> {
  await page.evaluate(agentSource)
}

async function arm(page: Page, mode: 'element' | 'region'): Promise<void> {
  await page.evaluate(
    (requested) => {
      ;(window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.arm(requested)
    },
    mode,
  )
}

async function drain(page: Page): Promise<PageEvent[]> {
  const raw = await page.evaluate(() => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.drain())
  const parsed = parseAgentDrain(raw)
  expect(parsed.dropped).toBe(0)
  return parsed.events
}

async function pickAt(page: Page, x: number, y: number): Promise<RawSelection> {
  await page.mouse.move(x, y)
  await page.mouse.click(x, y)
  const events = await drain(page)
  expect(events).toHaveLength(1)
  const event = events[0]
  expect(event.type).toBe('pick')
  if (event.type !== 'pick') throw new Error('expected a pick event')
  return event.selection
}

async function pickBox(page: Page, box: Box, where: 'center' | 'padding' = 'center'): Promise<RawSelection> {
  const x = where === 'padding' ? box.x + 8 : box.x + box.width / 2
  const y = where === 'padding' ? box.y + 8 : box.y + box.height / 2
  return pickAt(page, x, y)
}

async function locate(page: Page, selector: string): Promise<Box> {
  const locator = page.locator(selector).first()
  await locator.scrollIntoViewIfNeeded()
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  return box!
}

async function pickSelector(
  page: Page,
  selector: string,
  where: 'center' | 'padding' = 'center',
): Promise<RawSelection> {
  const box = await locate(page, selector)
  return pickBox(page, box, where)
}

async function pickOpenShadowButton(page: Page): Promise<RawSelection> {
  await page.locator('#open-host').scrollIntoViewIfNeeded()
  const box = await page.evaluate(() => {
    const host = document.getElementById('open-host')
    const button = host?.shadowRoot?.querySelector('button')
    if (button === null || button === undefined) return null
    const rect = button.getBoundingClientRect()
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  })
  expect(box).not.toBeNull()
  return pickBox(page, box!)
}

async function pickRegion(page: Page, selector: string): Promise<RawSelection> {
  const box = await locate(page, selector)
  await arm(page, 'region')
  const startX = box.x + 4
  const startY = box.y + 4
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 4, box.y + box.height - 4, { steps: 5 })
  await page.mouse.up()
  const events = await drain(page)
  expect(events).toHaveLength(1)
  const event = events[0]
  expect(event.type).toBe('pick')
  if (event.type !== 'pick') throw new Error('expected a pick event')
  return event.selection
}

test.beforeEach(async ({ page }) => {
  await openFixture(page, 'metadata.html')
  await injectAgent(page)
  await arm(page, 'element')
})

test('captures the labelled button with stable locators and unique flags', async ({ page }) => {
  const selection = await pickSelector(page, '#save-changes')
  expect(selection.label).toBe('button "Save changes"')
  expect(selection.element?.tag).toBe('button')
  expect(selection.element?.name).toBe('Save changes')
  expect(selection.element?.role).toBe('button')
  expect(selection.element?.text).toBe('Save')

  const locators = selection.element?.locators ?? []
  expect(locators.length).toBeGreaterThanOrEqual(3)
  expect(locators.length).toBeLessThanOrEqual(LIMITS.maxLocators)
  expect(locators[0]).toEqual({ kind: 'testid', value: 'save-changes', unique: true })
  expect(locators[1]).toEqual({ kind: 'id', value: 'save-changes', unique: true })
  expect(locators.every((candidate) => typeof candidate.unique === 'boolean' && candidate.unique)).toBe(true)

  const css = locators.find((candidate) => candidate.kind === 'css')
  expect(css?.value).toBeDefined()
  expect(css?.value).not.toContain('css-1x2y3z')

  const styles = selection.element?.styles ?? {}
  expect(Object.keys(styles).length).toBeGreaterThan(0)
  expect(Object.keys(styles).length).toBeLessThanOrEqual(LIMITS.maxStyleEntries)
  expect(Object.keys(styles).every((property) => (STYLE_ALLOWLIST as readonly string[]).includes(property))).toBe(true)
})

test('builds accessible names from labels, labelledby, placeholder, alt, and text', async ({ page }) => {
  const labelledby = await pickSelector(page, '#export-button')
  expect(labelledby.label).toBe('button "Export report"')
  expect(labelledby.element?.name).toBe('Export report')

  const email = await pickSelector(page, '#email-field')
  expect(email.label).toBe('input "Email address"')
  expect(email.element?.name).toBe('Email address')
  expect(email.element?.text).toBeUndefined()
  expect(JSON.stringify(email)).not.toContain('alice@example.com')
  expect(email.element?.domExcerpt).toContain('<input')
  expect(email.element?.domExcerpt).not.toContain('value=')

  const search = await pickSelector(page, '#search-field')
  expect(search.element?.name).toBe('Search catalog')

  const image = await pickSelector(page, '#logo-image')
  expect(image.element?.name).toBe('Example logo')
  expect(image.label).toBe('img "Example logo"')
  expect(image.element?.domExcerpt).not.toContain('img-secret')
})

test('omits duplicate or generated ids and keeps the tag fallback label', async ({ page }) => {
  const duplicate = await pickSelector(page, '#duplicate-target', 'center')
  expect(duplicate.element?.locators.some((candidate) => candidate.kind === 'id')).toBe(false)
  expect(duplicate.element?.locators.some((candidate) => candidate.kind === 'css')).toBe(true)

  const generated = await pickSelector(page, '#a1b2c3d4e5f6')
  expect(generated.element?.locators.some((candidate) => candidate.kind === 'id')).toBe(false)

  const summary = await pickSelector(page, '#summary-card', 'padding')
  expect(summary.label).toBe('div#summary-card')
  expect(summary.element?.name).toBeUndefined()
  const excerpt = summary.element?.domExcerpt ?? ''
  expect(excerpt).toContain('<span id="summary-total">')
  expect(excerpt).toContain('$42.00')
  expect(excerpt).not.toContain('onclick')
  expect(excerpt).not.toContain('hidden-script-token')
  expect(excerpt).not.toContain('href')
  expect(excerpt).not.toContain('private')
  expect(excerpt).not.toContain('<script')
  expect(await page.evaluate(() => (window as unknown as WindowWithAgent).__onclickRan)).toBe(false)
})

test('keeps link hrefs and password values out of the excerpt', async ({ page }) => {
  const link = await pickSelector(page, '#docs-link')
  expect(link.label).toBe('a "Docs"')
  expect(link.element?.role).toBe('link')
  expect(link.element?.domExcerpt).not.toContain('token-abc')
  expect(link.element?.domExcerpt).not.toContain('href')
  expect(page.url()).toContain('metadata.html')

  const password = await pickSelector(page, '#password-field')
  expect(password.label).toBe('input "Password"')
  expect(password.element?.name).toBe('Password')
  expect(JSON.stringify(password)).not.toContain('hunter2-secret')
  expect(password.element?.domExcerpt).not.toContain('value=')
  expect(password.element?.text).toBeUndefined()
})

test('descends open shadow roots and stops at closed shadow hosts', async ({ page }) => {
  const open = await pickOpenShadowButton(page)
  expect(open.element?.tag).toBe('button')
  expect(open.element?.id).toBe('shadow-save')
  expect(open.label).toBe('button "Inner save"')
  expect(open.element?.shadowPath?.join(' > ')).toContain('open-host')
  expect(open.element?.locators[0]).toEqual({ kind: 'testid', value: 'shadow-save', unique: true })

  const closed = await pickSelector(page, '#closed-host')
  expect(closed.element?.tag).toBe('div')
  expect(closed.element?.id).toBe('closed-host')
  expect(closed.label).toBe('div#closed-host')
  expect(closed.element?.shadowPath).toBeUndefined()
  expect(JSON.stringify(closed)).not.toContain('Closed inner')
})

test('selects an iframe element without reading its contents', async ({ page }) => {
  const box = await locate(page, '#preview-frame')
  const iframe = await pickAt(page, box.x + 3, box.y + box.height / 2)
  expect(iframe.element?.tag).toBe('iframe')
  expect(iframe.element?.id).toBe('preview-frame')
  expect(iframe.label).toBe('iframe "Preview"')
  expect(JSON.stringify(iframe)).not.toContain('inner-frame-secret')
  expect(iframe.element?.domExcerpt).not.toContain('srcdoc')
  expect(iframe.element?.domExcerpt).not.toContain('frames')
})

test('collects intersecting region text in document order and excludes outside text', async ({ page }) => {
  const region = await pickRegion(page, '#region-box')
  expect(region.scope).toBe('region')
  expect(region.element).toBeUndefined()
  const text = region.region?.text ?? ''
  expect(text).toContain('Region alpha.')
  expect(text).toContain('Region beta.')
  expect(text.indexOf('Region alpha.')).toBeLessThan(text.indexOf('Region beta.'))
  expect(text).not.toContain('Outside text.')
})

test('caps collected region text at the shared limit', async ({ page }) => {
  const region = await pickRegion(page, '#long-region')
  const text = region.region?.text ?? ''
  expect(text.length).toBeGreaterThan(0)
  expect(text.length).toBeLessThanOrEqual(LIMITS.maxRegionTextLength)
  expect(text).toContain('longword-0')
})
