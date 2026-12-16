import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { LIMITS, type AgentApi } from '../../src/shared/contract'
import {
  parseAgentRunCommand,
  parseAgentRunResult,
  type AgentRunCommand,
  type AgentRunOutcome,
} from '../../src/shared/tools'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const agentSource = readFileSync(path.join(root, 'dist/page-agent.js'), 'utf8')

type WindowWithAgent = Window & {
  __DSH_BROWSER_ANNOTATOR__: AgentApi
  __toolClicks: number
  __toolSubmits: number
  __titleInputs: number
  __titleChanges: number
  __editorInputs: number
}

type SnapshotElement = {
  ref: string
  tag: string
  role?: string
  name?: string
  text?: string
  rect: { x: number; y: number; width: number; height: number }
  disabled: boolean
}

type SnapshotOutcome = Extract<AgentRunOutcome, { ok: true; action: 'snapshot' }>

async function openFixture(page: Page): Promise<void> {
  const body = readFileSync(path.join(root, 'tests/fixtures/tools.html'), 'utf8')
  await page.route('https://annotator.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body }),
  )
  await page.goto('https://annotator.test/tools.html')
  await page.evaluate(agentSource)
}

async function run(page: Page, command: AgentRunCommand | Record<string, unknown>): Promise<AgentRunOutcome> {
  const commandJson = JSON.stringify(command)
  const parsedCommand = parseAgentRunCommand(command)
  const raw = await page.evaluate(
    (input) => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.run(input),
    commandJson,
  )
  const outcome = JSON.parse(raw) as unknown
  if (parsedCommand !== null) {
    const validated = parseAgentRunResult(parsedCommand, outcome)
    expect(validated, `invalid agent result for ${JSON.stringify(command)}: ${raw}`).not.toBeNull()
    return validated!
  }
  return outcome as AgentRunOutcome
}

function findElement(outcome: SnapshotOutcome, name: string): SnapshotElement {
  const element = outcome.elements.find((entry) => entry.name === name)
  expect(element, `snapshot element named "${name}"`).toBeDefined()
  return element!
}

async function snapshot(page: Page, args: Record<string, unknown> = {}): Promise<SnapshotOutcome> {
  const outcome = await run(page, { action: 'snapshot', ...args })
  expect(outcome.ok).toBe(true)
  if (!outcome.ok || outcome.action !== 'snapshot') throw new Error('snapshot failed')
  return outcome
}

test('exposes agent API version 3, run, and visual controls', async ({ page }) => {
  await openFixture(page)
  const state = await page.evaluate(() => {
    const api = (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__
    return {
      version: api.version,
      hasRun: typeof api.run === 'function',
      hasClearVisual: typeof api.clearVisual === 'function',
      hasVisualCount: typeof api.visualCount === 'function',
    }
  })
  expect(state).toEqual({ version: 3, hasRun: true, hasClearVisual: true, hasVisualCount: true })
})

test('snapshots visible semantic candidates, shadow DOM, limits, and text', async ({ page }) => {
  await openFixture(page)
  const outcome = await snapshot(page, { includeText: true, maxElements: 80, maxTextLength: 30 })
  const names = outcome.elements.map((entry) => entry.name).filter(Boolean)
  expect(names).toContain('Save')
  expect(names).toContain('Editor')
  expect(names).toContain('Shadow action')
  expect(names).not.toContain('Secret')
  expect(names).not.toContain('Upload')
  expect(names).not.toContain('Hidden')
  expect(outcome.elements.some((entry) => entry.tag === 'input' && entry.name === 'Title')).toBe(true)
  expect(outcome.elements.every((entry) => entry.ref.startsWith('e'))).toBe(true)
  expect(outcome.page.url).toBe('https://annotator.test/tools.html')
  expect(outcome.page.title).toBe('Tools fixture')
  expect(outcome.page.viewport.width).toBe(1280)
  expect(outcome.text?.length ?? 0).toBeLessThanOrEqual(30)
  expect(outcome.text).toContain('Tools fixture')
  expect(outcome.elementsTruncated).toBe(false)

  const withoutText = await snapshot(page, { includeText: false })
  expect(withoutText.text).toBeUndefined()

  const short = await snapshot(page, { maxElements: 3 })
  expect(short.elements.length).toBe(3)
  expect(short.elementsTruncated).toBe(true)
})

test('annotates snapshot refs and regions with the shared selection shape', async ({ page }) => {
  await openFixture(page)
  const first = await snapshot(page)
  const save = findElement(first, 'Save')

  const refOutcome = await run(page, { action: 'annotate_ref', ref: save.ref })
  expect(refOutcome.ok).toBe(true)
  if (!refOutcome.ok || refOutcome.action !== 'annotate_ref') throw new Error('annotate_ref failed')
  expect(refOutcome.selection.scope).toBe('element')
  expect(refOutcome.selection.label).toBe('button "Save"')
  expect(refOutcome.selection.element?.tag).toBe('button')
  expect(refOutcome.selection.element?.locators.length).toBeGreaterThan(0)
  expect(refOutcome.selection.rect).toEqual(save.rect)
  expect(refOutcome.selection.documentRect.x).toBeGreaterThanOrEqual(0)
  expect(refOutcome.selection.page.url).toBe('https://annotator.test/tools.html')

  const regionOutcome = await run(page, { action: 'annotate_region', rect: { x: 10, y: 10, width: 500, height: 200 } })
  expect(regionOutcome.ok).toBe(true)
  if (!regionOutcome.ok || regionOutcome.action !== 'annotate_region') throw new Error('annotate_region failed')
  expect(regionOutcome.selection.scope).toBe('region')
  expect(regionOutcome.selection.label).toBe('Region 500x200')
  expect(regionOutcome.selection.region?.text).toContain('Region words')
})

test('expires old refs after the next snapshot and rejects malformed commands', async ({ page }) => {
  await openFixture(page)
  const first = await snapshot(page)
  const oldRef = first.elements[first.elements.length - 1]!.ref
  await snapshot(page, { maxElements: 1 })

  const stale = await run(page, { action: 'annotate_ref', ref: oldRef })
  expect(stale).toMatchObject({ ok: false, error: { code: 'stale-ref' } })

  const raw = await page.evaluate(
    (input) => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.run(input),
    '{bad json',
  )
  expect(JSON.parse(raw)).toMatchObject({ ok: false, error: { code: 'invalid-command' } })

  const unknown = await run(page, { action: 'evaluate', code: '1' })
  expect(unknown).toMatchObject({ ok: false, error: { code: 'invalid-command' } })

  const oversized = await page.evaluate(
    (input) => (window as unknown as WindowWithAgent).__DSH_BROWSER_ANNOTATOR__.run(input),
    'x'.repeat(LIMITS.maxAgentRunLength + 1),
  )
  expect(JSON.parse(oversized)).toMatchObject({ ok: false, error: { code: 'invalid-command' } })
})

test('prepares and falls back for click, and rejects disabled targets', async ({ page }) => {
  await openFixture(page)
  const outcome = await snapshot(page)
  const save = findElement(outcome, 'Save')
  const disabled = findElement(outcome, 'Disabled')

  const prepared = await run(page, { action: 'prepare_click', ref: save.ref })
  expect(prepared.ok).toBe(true)
  if (!prepared.ok || prepared.action !== 'prepare_click') throw new Error('prepare_click failed')
  expect(prepared.target).toEqual({ ref: save.ref, label: 'button "Save"' })
  expect(prepared.center.x).toBeGreaterThanOrEqual(save.rect.x)
  expect(prepared.center.x).toBeLessThanOrEqual(save.rect.x + save.rect.width)
  expect(prepared.center.y).toBeGreaterThanOrEqual(save.rect.y)
  expect(prepared.center.y).toBeLessThanOrEqual(save.rect.y + save.rect.height)

  const fallback = await run(page, { action: 'click_fallback', ref: save.ref })
  expect(fallback).toMatchObject({ ok: true, action: 'click_fallback', target: { ref: save.ref } })
  expect(await page.evaluate(() => (window as unknown as WindowWithAgent).__toolClicks)).toBe(1)

  const blocked = await run(page, { action: 'prepare_click', ref: disabled.ref })
  expect(blocked).toMatchObject({ ok: false, error: { code: 'target-disabled' } })
})

test('types into inputs and contenteditable through fallback commands', async ({ page }) => {
  await openFixture(page)
  const outcome = await snapshot(page)
  const title = findElement(outcome, 'Title')
  const editor = findElement(outcome, 'Editor')
  const readonly = findElement(outcome, 'Readonly')

  const prepared = await run(page, { action: 'prepare_type', ref: title.ref })
  expect(prepared).toMatchObject({ ok: true, action: 'prepare_type', target: { ref: title.ref } })
  expect(await page.locator('#title').inputValue()).toBe('')
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('title')

  const typed = await run(page, { action: 'type_fallback', ref: title.ref, text: 'Hello' })
  expect(typed).toMatchObject({ ok: true, action: 'type_fallback', target: { ref: title.ref }, length: 5 })
  expect(await page.locator('#title').inputValue()).toBe('Hello')
  const counters = await page.evaluate(() => {
    const state = window as unknown as WindowWithAgent
    return { inputs: state.__titleInputs, changes: state.__titleChanges }
  })
  expect(counters.inputs).toBeGreaterThanOrEqual(2)
  expect(counters.changes).toBeGreaterThanOrEqual(1)

  await run(page, { action: 'prepare_type', ref: editor.ref })
  const edited = await run(page, { action: 'type_fallback', ref: editor.ref, text: 'Rich text' })
  expect(edited).toMatchObject({ ok: true, action: 'type_fallback', length: 9 })
  expect(await page.locator('#editor').textContent()).toBe('Rich text')

  const blocked = await run(page, { action: 'prepare_type', ref: readonly.ref })
  expect(blocked).toMatchObject({ ok: false, error: { code: 'target-not-editable' } })
})

test('presses fallback keys and dispatches form submit on Enter', async ({ page }) => {
  await openFixture(page)
  await page.evaluate(() => {
    ;(document.getElementById('form-input') as HTMLInputElement).focus()
  })
  const outcome = await run(page, { action: 'press_fallback', key: 'Enter' })
  expect(outcome).toMatchObject({ ok: true, action: 'press_fallback', key: 'Enter' })
  expect(await page.evaluate(() => (window as unknown as WindowWithAgent).__toolSubmits)).toBe(1)

  const invalid = await run(page, { action: 'press_fallback', key: 'F1' })
  expect(invalid).toMatchObject({ ok: false, error: { code: 'invalid-command' } })

  await page.evaluate(() => {
    ;(document.getElementById('form-notes') as HTMLTextAreaElement).focus()
  })
  const multiline = await run(page, { action: 'press_fallback', key: 'Enter' })
  expect(multiline).toMatchObject({ ok: true, action: 'press_fallback', key: 'Enter' })
  expect(await page.evaluate(() => (window as unknown as WindowWithAgent).__toolSubmits)).toBe(1)
})

test('rejects hidden, removed, and unfocusable targets without mutating them', async ({ page }) => {
  await openFixture(page)
  const outcome = await snapshot(page)
  const save = findElement(outcome, 'Save')
  const title = findElement(outcome, 'Title')

  await page.evaluate(() => {
    const saveButton = document.getElementById('save')!
    const titleInput = document.getElementById('title')!
    saveButton.style.display = 'none'
    titleInput.style.display = 'none'
    ;(document.getElementById('form-input') as HTMLInputElement).focus()
  })
  expect(await run(page, { action: 'prepare_click', ref: save.ref })).toMatchObject({
    ok: false,
    error: { code: 'invalid-target' },
  })
  expect(await run(page, { action: 'click_fallback', ref: save.ref })).toMatchObject({
    ok: false,
    error: { code: 'invalid-target' },
  })
  expect(await run(page, { action: 'annotate_ref', ref: save.ref })).toMatchObject({
    ok: false,
    error: { code: 'invalid-target' },
  })
  expect(await run(page, { action: 'prepare_type', ref: title.ref })).toMatchObject({
    ok: false,
    error: { code: 'invalid-target' },
  })
  expect(await page.locator('#title').inputValue()).toBe('Old')
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('form-input')

  await page.evaluate(() => {
    document.getElementById('save')!.remove()
  })
  expect(await run(page, { action: 'prepare_click', ref: save.ref })).toMatchObject({
    ok: false,
    error: { code: 'stale-ref' },
  })
  expect(await run(page, { action: 'annotate_ref', ref: save.ref })).toMatchObject({
    ok: false,
    error: { code: 'stale-ref' },
  })
})

test('redacts and bounds explicit page roles in snapshots and annotations', async ({ page }) => {
  await openFixture(page)
  await page.evaluate(() => {
    const button = document.createElement('button')
    button.id = 'role-target'
    button.textContent = 'Role target'
    button.setAttribute('aria-label', 'Role target')
    button.setAttribute('role', `token=abc123def456${'x'.repeat(160)}`)
    document.querySelector('main')!.appendChild(button)
  })
  const outcome = await snapshot(page)
  const target = findElement(outcome, 'Role target')
  expect(target.role).toBeDefined()
  expect(target.role!.length).toBeLessThanOrEqual(LIMITS.maxRoleLength)
  expect(target.role).not.toContain('abc123def456')

  const annotation = await run(page, { action: 'annotate_ref', ref: target.ref })
  expect(annotation.ok).toBe(true)
  if (annotation.ok && annotation.action === 'annotate_ref') {
    expect(annotation.selection.element?.role?.length ?? 0).toBeLessThanOrEqual(LIMITS.maxRoleLength)
    expect(annotation.selection.element?.role).not.toContain('abc123def456')
  }
})

test('scrolls by direction and by ref', async ({ page }) => {
  await openFixture(page)
  await page.evaluate(() => window.scrollTo(0, 0))
  const directional = await run(page, { action: 'scroll', direction: 'down', amount: 800 })
  expect(directional.ok).toBe(true)
  if (!directional.ok || directional.action !== 'scroll') throw new Error('scroll failed')
  expect(directional.scroll.y).toBeGreaterThanOrEqual(700)
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(700)

  await page.evaluate(() => window.scrollTo(0, 0))
  const outcome = await snapshot(page)
  const bottom = findElement(outcome, 'Bottom action')
  const byRef = await run(page, { action: 'scroll', ref: bottom.ref })
  expect(byRef).toMatchObject({ ok: true, action: 'scroll', target: { ref: bottom.ref } })
  if (byRef.ok && byRef.action === 'scroll') expect(byRef.scroll.y).toBeGreaterThan(0)
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
})
