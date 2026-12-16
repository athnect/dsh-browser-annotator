# Browser Annotator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the approved Browser Annotator plugin for DeepSeek Harness (DSH) Desktop: a local-only, English-only, MIT-licensed, cross-platform plugin that lets a user select page elements or regions and add them to the conversation from a plugin-owned right-sidebar tab.

**Architecture:** A client-only DSH bundle. The Host half is an empty mount row. A React client plugin registers an additive `browser-annotator` tab type, owns a Desktop browser guest lease, injects a self-contained page agent with `webview.executeJavaScript`, and uses existing DSH client services for composer quotes, session messages, and screenshot upload. There is no plugin server, listener, Host route, native helper, or external request.

**Tech Stack:** TypeScript, esbuild, Vitest, Playwright, npm. React is supplied by the DSH client module table; there are no runtime npm dependencies. The page agent is plain DOM TypeScript bundled into an IIFE string.

**Spec:** docs/superpowers/specs/2026-12-16-dsh-browser-annotator-design.md

## Global Constraints

- Package, repository, and client module id: `dsh-browser-annotator`. Public repository: `https://github.com/athnect/dsh-browser-annotator`. License: MIT. Distribution: install from GitHub (`dsh plugin --profile desktop add github:athnect/dsh-browser-annotator`); no npm publication.
- Target: DSH Desktop 0.3.x; the Desktop guest-lease bridge must have `protocolVersion === 1`. Windows is the first validation target, then Ubuntu, then macOS. No native modules or OS-specific helpers.
- No plugin Host behavior: no Host tool, prompt section, service, route, listener, subprocess, extension, or custom server. The plugin code makes no `fetch`, XHR, WebSocket, EventSource, beacon, DNS, telemetry, update-check, or remote-asset call. No runtime dependencies; no install lifecycle scripts.
- Page content is untrusted evidence. Never read cookies, storage, headers, credentials, or form values. Never put page HTML into DSH UI as markup. Comments are user-authored text. Screenshots are opt-in per send and off by default.
- Tab definition: id `dsh-browser-annotator`, kind `browser-annotator`, title `Annotator`, `multiple: true`, `keepMounted: true`. Guide entry: id `annotator`, title `Browser Annotator`, description `Pick elements or regions on a page and add them to the conversation.` No takeover of the built-in `browser` kind.
- Limits: 12 pending items; 2,000 characters per comment, visible-text excerpt, and DOM excerpt; 1,200 characters of region text; 16 styles from the fixed allow-list; 6 locator candidates; 48,000 characters total context. Reduce styles, then DOM excerpts, then locators beyond the best three, then page text to a marked 400-character cap. Comments and required identity fields are never truncated. If still over limit, refuse to add/send.
- Model-facing URLs: keep scheme, host, port, and pathname; replace every query value with `redacted`; keep a fragment only when it starts with `/` or `!/`, applying the same query-value redaction inside it; omit other fragments. Full URLs stay visible in the tab and are used for local pin matching.
- Storage account: `dsh-browser-annotator:cwd:<workspace path>` when the workspace snapshot is ready and contains the session, otherwise `dsh-browser-annotator:session:<sessionId>`. Hidden tabs stop armed picking; they keep the page, lease, and pending batch. Approved popup requests open a new Annotator tab with `params.url`.
- All authored text is English. No CJK code points in any tracked text file. No code, copy, icons, images, or docs copied from prior plugins. The only organization reference is the public GitHub owner/URL.
- Built artifacts `lib/index.js`, `lib/client.js`, and the page-agent bundle source are committed; contributors run `npm run build`.

## Review Focus

1. Malformed or hostile page events crossing `executeJavaScript` (wrong shapes, `NaN`/`Infinity`, extra keys, oversized strings) must be dropped without corrupting state or throwing.
2. Strict page CSP and open/closed shadow roots: the agent must work with CSSOM-only overlay styles, descend into open shadow roots, never enter closed ones, and stop page clicks/links while armed.
3. A maximum-size batch and oversized locator fields must reduce deterministically and then refuse cleanly; comments must never be truncated.
4. `insertQuote` returning false, screenshot capture or upload failure, or prompt failure must keep the batch intact and perform no partial send.
5. Closing a tab while lease acquisition is pending, or disposing twice, must release once and leave no unhandled rejection; approved popup requests must open a new Annotator tab without touching the current batch.

---

### Task 1: Repository foundation, build, and loader shape

**Files:**
- Create: `package.json`, `package-lock.json`, `.gitignore`, `tsconfig.json`, `playwright.config.ts`, `cordis.patch.yml`, `scripts/build.mjs`, `src/index.ts`, `src/client/index.tsx`, `src/types/dsh.d.ts`, `src/types/virtual.d.ts`
- Test: `tests/unit/build.test.ts`

**Interfaces:**
- Consumes: the design document and preview already in `docs/`.
- Produces: client bundle `lib/client.js` wrapped as `window.__ModuleLoader__.load({ id: 'dsh-browser-annotator', factory(require) { ... return plugin } })`; host bundle `lib/index.js`; page-agent build target `dist/page-agent.js`; plugin object `{ inject: string[], apply(ctx): void }`.

- [ ] **Step 1: Write the failing build and manifest test**

```ts
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { beforeAll, expect, it } from 'vitest'

beforeAll(() => { execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' }) })

it('has the public package metadata and no install scripts', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  expect(pkg.name).toBe('dsh-browser-annotator')
  expect(pkg.license).toBe('MIT')
  expect(pkg.repository.url).toContain('github.com/athnect/dsh-browser-annotator')
  expect(pkg.dependencies ?? {}).toEqual({})
  expect(pkg.dsh.bundle.patch).toBe('./cordis.patch.yml')
  expect(pkg.dsh.client.platform).toBe('web')
  for (const name of ['preinstall', 'install', 'postinstall', 'prepare']) expect(pkg.scripts?.[name]).toBeUndefined()
})

it('loads the built client factory through the DSH module loader', () => {
  let loaded: { id: string; factory: (require: (id: string) => unknown) => any } | undefined
  const window = { __ModuleLoader__: { load(entry: typeof loaded) { loaded = entry } } }
  runInNewContext(readFileSync('lib/client.js', 'utf8'), { window })
  const plugin = loaded!.factory((id) => {
    if (id === 'react') return new Proxy({}, { get: () => () => null })
    throw new Error(`unexpected require ${id}`)
  })
  expect(loaded!.id).toBe('dsh-browser-annotator')
  expect(plugin.inject).toContain('slots')
  expect(plugin.inject).toContain('locale')
  expect(typeof plugin.apply).toBe('function')
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/unit/build.test.ts`  
Expected: FAIL because the package and build files do not exist.

- [ ] **Step 3: Implement the scaffold and build**

Add the package manifest with `"type": "module"`, `"exports": { ".": "./lib/index.js", "./client": "./lib/client.js", "./package.json": "./package.json" }`, `"files"` for `lib`, `docs`, `LICENSE`, `README.md`, `CHANGELOG.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `cordis.patch.yml`, `"engines": { "node": ">=20", "dsh": ">=0.3.0-rc.2 <0.4.0" }`, and `"dsh"` fields with the constraint tab/client packages. Add `cordis.patch.yml` inserting one row `{ id: 'dsh-browser-annotator', name: 'dsh-browser-annotator' }`. Implement `src/index.ts` as `export const name = 'dsh-browser-annotator'; export function apply(): void {}` and a minimal client plugin object exporting `inject: ['slots', 'locale']` and an empty `apply`.

`scripts/build.mjs` must:
1. bundle `src/index.ts` to `lib/index.js` as ESM for Node;
2. bundle `src/client/index.tsx` to CommonJS format with `react` external, browser platform, JSX transform using `React.createElement`, then wrap that output in the `window.__ModuleLoader__.load` factory shown above and return the compiled default export as the factory result;
3. write `lib/client.js`;
4. create `dist/page-agent.js` once the page-agent entry exists (Task 3); before then the build may skip it.

Use local `src/types/dsh.d.ts` declarations for the few DSH globals and services used later; do not require non-public DSH packages. Add `src/types/virtual.d.ts` declaring `virtual:page-agent-source` as `string`.

Install development tooling with `npm install --save-dev typescript esbuild vitest @playwright/test @types/node @types/react`; generate and commit `package-lock.json`. Configure `tsconfig.json` with strict checking, bundler resolution, and classic JSX (`jsx: "react"`). Configure Playwright with Chromium, `testDir: './tests/page-agent'`, and a `list` reporter.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/unit/build.test.ts`  
Expected: PASS, with `lib/index.js` and `lib/client.js` present.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json .gitignore tsconfig.json playwright.config.ts cordis.patch.yml scripts/build.mjs src tests/unit/build.test.ts lib
git commit -s -m "feat: scaffold plugin build and loader"
```

---

### Task 2: Shared contract, URL policy, validation, and context formatter

**Files:**
- Create: `src/shared/contract.ts`, `src/shared/url.ts`, `src/shared/validate.ts`, `src/shared/format.ts`
- Test: `tests/unit/url.test.ts`, `tests/unit/validate.test.ts`, `tests/unit/format.test.ts`

**Interfaces:**
- Consumes: none.
- Produces:
  - `PROTOCOL_VERSION = 1`, `AGENT_GLOBAL = '__DSH_BROWSER_ANNOTATOR__'`, `LIMITS` with the exact values in Global Constraints.
  - Types: `PickMode`, `Rect`, `Viewport`, `LocatorKind`, `LocatorCandidate`, `ElementMetadata`, `RegionMetadata`, `PageInfo`, `RawSelection`, `PendingSelection`, `SelectionMark`, `PageEvent`, `AgentApi`.
  - `normalizeHttpUrl(input: string): { ok: true; url: string } | { ok: false; reason: 'empty' | 'invalid' | 'protocol' | 'credentials' }`
  - `redactUrlForContext(input: string): string`
  - `parseAgentDrain(raw: unknown): { events: PageEvent[]; dropped: number }`
  - `formatSelectionContext(items: readonly PendingSelection[], options?: { screenshotIncluded?: boolean; currentPageUrl?: string }): { ok: true; text: string; omitted: string[] } | { ok: false; reason: 'context-too-large' }`

`AgentApi` is `{ readonly version: 1; arm(mode: PickMode): boolean; disarm(): void; isArmed(): boolean; setMarks(marks: readonly SelectionMark[]): void; clearMarks(): void; drain(): string }`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/url.test.ts` must cover: valid HTTP(S) URLs; rejection of `javascript:`, `file:`, `data:`, relative input, empty input, and URLs with credentials; and:

```ts
expect(redactUrlForContext('https://shop.example/checkout?user=alice&token=secret#/orders?tab=open'))
  .toBe('https://shop.example/checkout?user=redacted&token=redacted#/orders?tab=redacted')
expect(redactUrlForContext('https://shop.example/docs#install')).toBe('https://shop.example/docs')
```

`tests/unit/validate.test.ts` must prove that invalid JSON is dropped, an event with a wrong version is dropped, a pick with an unknown key or a non-finite number is dropped, oversized strings are rejected, and a valid event survives with `dropped === 0`.

`tests/unit/format.test.ts` must cover: the header `Browser selection context (v1).`; the untrusted-evidence notice; the redacted page URL; user comments; locator, style, and DOM fields; the omitted-fields list in the fixed reduction order; a screenshot note that names the current page when `screenshotIncluded` is true; intact comments for 12 maximum-size items; and a refusal with `reason: 'context-too-large'` when the required fields plus comments still exceed 48,000 characters.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/url.test.ts tests/unit/validate.test.ts tests/unit/format.test.ts`  
Expected: FAIL because the shared modules do not exist.

- [ ] **Step 3: Implement the shared modules**

Define every type and limit in `contract.ts`. In `validate.ts`, require exact shapes for the event root and selection objects, accept only the documented fields, require finite numbers, enforce the per-field caps, and return valid events while counting dropped ones. The `PageEvent` union is `ready`, `pick`, `cancel`, and `error`. In `format.ts`, render plain English text with a header, an explicit untrusted page-evidence sentence, numbered selection blocks, and `User comment:` lines. Use `redactUrlForContext` for every page URL. Apply the Global Constraints reduction order exactly; never truncate or remove comments; return the refusal result if the final text exceeds 48,000 characters. Do not use any network API.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/url.test.ts tests/unit/validate.test.ts tests/unit/format.test.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared tests/unit/url.test.ts tests/unit/validate.test.ts tests/unit/format.test.ts
git commit -s -m "feat: add selection contract, URL policy, and context formatter"
```

---

### Task 3: Page agent core, overlay, picking, and event queue

**Files:**
- Create: `src/page-agent/index.ts`, `src/page-agent/overlay.ts`, `src/page-agent/pick.ts`
- Create: `tests/fixtures/picking.html`, `tests/fixtures/picking-csp.html`, `tests/page-agent/picking.spec.ts`
- Modify: `scripts/build.mjs`

**Interfaces:**
- Consumes: Task 2 types.
- Produces: an IIFE at `dist/page-agent.js` that installs `window.__DSH_BROWSER_ANNOTATOR__` implementing `AgentApi`. The overlay host is `[data-dsh-browser-annotator]`, has a closed shadow root, and carries `data-mark-count` reflecting the current number of marks.

- [ ] **Step 1: Write the failing Playwright tests**

Use `page.evaluate(agentSource)` to inject the built script. Test cases:

- injecting twice leaves exactly one overlay host, with a closed shadow root and `pointer-events: none`;
- `arm('element')` returns true; a click on a fixture button queues one `pick` event with `scope: 'element'`, a positive rect and document rect, and a page URL/title; the fixture's own click listener did not run;
- after a pick, picking remains armed; `Escape` disarms and queues a `cancel` event;
- `arm('region')`, pointer drag, and release queue a `region` pick with a positive rect and no element metadata;
- `setMarks([{ order: 2, scope: 'region', rect: { ... } }])` updates `data-mark-count`; `clearMarks()` resets it;
- `drain()` empties the queue; malformed API input does not throw.
- a page with `default-src 'none'; style-src 'none'` still arms and picks with CSSOM styles.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node scripts/build.mjs && npx playwright test tests/page-agent/picking.spec.ts`  
Expected: FAIL because the page-agent entry and bundle do not exist.

- [ ] **Step 3: Implement the page agent**

Install one overlay host in the document with CSSOM-only styles and a closed shadow root. Keep hover, pill, and pending marks in separate layers. Arm and disarm capture-phase pointer, mouse, click, keydown, and scroll/resize handlers; stop links/buttons/forms from activating while armed; do not block scrolling. Use hit-testing for element picks and descend into open shadow roots. For region picks, draw a live rectangle, ignore clicks under 4 px, clamp to the viewport, and stay armed after a selection. Store marks by document coordinates so they scroll with the page.

Queue at most one event per action, cap the queue, and implement `drain()` as a JSON string. Keep the API versioned at 1. Do not add timers inside the page agent; polling is owned by the client. `setMarks` draws numbered pins and dashed region outlines from document rects. Update `scripts/build.mjs` to bundle `src/page-agent/index.ts` as an IIFE into `dist/page-agent.js`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node scripts/build.mjs && npx playwright test tests/page-agent/picking.spec.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/page-agent scripts/build.mjs tests/fixtures/picking.html tests/page-agent/picking.spec.ts dist/page-agent.js
git commit -s -m "feat: add page agent core and overlay picking"
```

Note: `dist/page-agent.js` is a build artifact used by tests; keep it out of the package's published files if it is not part of `lib`.

---

### Task 4: Safe element metadata and locator candidates

**Files:**
- Create: `src/page-agent/snapshot.ts`, `src/page-agent/locator.ts`
- Create: `tests/fixtures/metadata.html`, `tests/page-agent/metadata.spec.ts`
- Modify: `src/page-agent/pick.ts`

**Interfaces:**
- Consumes: `ElementMetadata`, `RegionMetadata`, `LocatorCandidate`, `LIMITS`.
- Produces: element picks with populated metadata and locators; region picks with bounded contained text. Internal functions: `describeElement(element: Element): { element: ElementMetadata; label: string }` and `describeRegion(rect: Rect): RegionMetadata`.

- [ ] **Step 1: Write the failing Playwright metadata tests**

Fixture elements must include: a button with `data-testid`, unique `id`, stable class, hashed class, `aria-label`; a duplicate-id element; a link with short unique text; an input with a `<label>`; a password input with a secret `value`; a container with an `onclick` attribute, a `<script>`, and a `<span>`; an open-shadow-root custom element with an inner button; a closed-shadow-root custom element; and a region box with several text paragraphs.

Assertions:
- first locator kind is `testid`; stable `id` is the second candidate; each candidate has the correct `unique` flag; hashed classes are absent from the CSS candidate; candidates are capped at 6;
- the label is `button "Save changes"` for the aria-labelled button; the named input uses its label text; the div fallback uses `tag#id` when no accessible name exists;
- `domExcerpt` strips `<script>`, inline handlers, `value`, `src`, `href`, and other secrets; the password input value does not appear; inputs are described by type/name, not value;
- `styles` contains only keys from the 16-key allow-list and at most 16 entries;
- an element inside an open shadow root records a `shadowPath`; a closed shadow root selects its host;
- a region's text contains intersecting visible paragraphs in document order, excludes outside text, and is capped at 1,200 characters;
- an iframe element is selectable as an element but its contents are not read.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node scripts/build.mjs && npx playwright test tests/page-agent/metadata.spec.ts`  
Expected: FAIL because metadata and locators are not populated.

- [ ] **Step 3: Implement snapshot and locator rules**

Implement the locator order: stable test attribute (`data-testid`, `data-test`, `data-qa`), unique stable id, unique ARIA role plus accessible name, short unique text scoped to the tag, stable CSS path. Skip ids or classes that look generated; limit values to the shared caps. Build accessible names from `aria-label`, `aria-labelledby`, associated label, `alt`, `placeholder`, `title`, then bounded text content. Compute the style allow-list: color, background-color, display, position, width, height, margin, padding, border, border-radius, font-family, font-size, font-weight, line-height, opacity, z-index. Build a sanitized tree string with an attribute allow-list; never read form values. Collect region text with a text-node walker and client-rect intersection. Keep the agent self-contained and framework-free.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node scripts/build.mjs && npx playwright test tests/page-agent/metadata.spec.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/page-agent/snapshot.ts src/page-agent/locator.ts src/page-agent/pick.ts tests/fixtures/metadata.html tests/page-agent/metadata.spec.ts dist/page-agent.js
git commit -s -m "feat: capture safe element metadata and locators"
```

---

### Task 5: Client plugin registration and browser surface

**Files:**
- Create: `src/client/index.tsx`, `src/client/AnnotatorTab.tsx`, `src/client/BrowserBar.tsx`, `src/client/copy.ts`, `src/client/icons.tsx`, `src/client/styles.ts`, `src/client/guest-lease.ts`, `src/client/dsh-types.ts`
- Modify: `scripts/build.mjs`
- Test: `tests/unit/plugin-registration.test.ts`, `tests/unit/guest-lease.test.ts`

**Interfaces:**
- Consumes: shared contract; page-agent bundle string.
- Produces:
  - `canUseDesktopBridge(scope: unknown): boolean`
  - `storageAccountFor(snapshot: { phase: string; items: Array<{ path: string; sessionIds: string[] }> } | undefined, sessionId: string): string | undefined`
  - `GuestLeaseSession` class: `constructor(bridge, storageAccount, onOpen)`; `start(): Promise<{ lease: string; partition: string }>`; `dispose(): Promise<void>`.
  - Client plugin object registered under module-loader id `dsh-browser-annotator`, registering the tab definition and body slot; slot inject passes `{ t, sessions, fileUpload }`.

`GuestLeaseSession` must acquire once, subscribe through `onOpenRequested` after acquisition, release once on `dispose`, handle disposal before acquisition resolves, and make a second dispose harmless. `storageAccountFor` returns `dsh-browser-annotator:cwd:<path>` for a matching ready workspace, `dsh-browser-annotator:session:<sessionId>` for a ready snapshot without a match, and `undefined` when not ready. `canUseDesktopBridge` requires `dshDesktop.protocolVersion === 1` and the acquire, release, and onOpenRequested functions.

- [ ] **Step 1: Write the failing registration and lease tests**

Registration test: load `lib/client.js` through a fake module loader; define a fake `require` returning a React proxy; assert the factory returns `{ inject, apply }`; with `globalThis.dshDesktop` set to protocol version 1 and a stub bridge, call `apply` with a fake context whose `inject` invokes the callback with fake sidebar, slots, sessions, and fileUpload services. Assert the dictionary registers with locale `en`, `sidebarRightTabs.register` receives `{ id: 'dsh-browser-annotator', kind: 'browser-annotator', multiple: true, keepMounted: true, guide: [{ id: 'annotator', ... }] }`, and the body registers under `sidebar.right.pane.tab` with key `dsh-browser-annotator`. With no `dshDesktop`, assert nothing registers.

Lease tests use a fake bridge with deferred acquisition: assert one acquire, one release, listener unsubscribed on dispose, listener call forwards the URL, dispose before acquire release exactly once, duplicate dispose does not reject.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node scripts/build.mjs && npx vitest run tests/unit/plugin-registration.test.ts tests/unit/guest-lease.test.ts`  
Expected: FAIL because the client modules do not exist.

- [ ] **Step 3: Implement the client plugin and browser surface**

Register the locale dictionary for the `en` locale only, then inject `sidebarRight`, `sidebarRightTabs`, `sessions`, and `fileUpload`. Register the tab definition in an effect and the body in `sidebar.right.pane.tab`; do not register when the Desktop bridge is unavailable. Pass `t`, `sessions`, and `fileUpload` to the body.

In `AnnotatorTab`, read `tab` and `useWorkspaces` from the standard props. Resolve the storage account with a 4-second session fallback. Use `GuestLeaseSession` with `window.dshDesktop.browser`; create one `<webview>` with `name={lease}`, `partition`, `allowpopups`, and `src="about:blank#<lease>"`, append it inside the component's container, and remove it on cleanup. Wire `dom-ready`, `did-start-loading`, `did-stop-loading`, `did-navigate`, `page-title-updated`, and `did-fail-load` to component state. Handle approved `onOpenRequested` URLs by calling `tab.actions.openTab('browser-annotator', { params: { url } })`. Validate URLs with `normalizeHttpUrl` before navigation; show an inline error when invalid. Disarm picking when the tab becomes hidden. Inject the page-agent IIFE on `dom-ready` and after document navigation, verifying `version === 1`; retry injection a bounded number of times. Render `BrowserBar` with Back, Forward, Reload, URL input, and Go, plus a minimal toolbar with Pick element, Pick region, and Clear. Render an empty selections area and a notice when the bridge or page is unavailable. Use a scoped `<style>` element with `--dsw-alias-*` tokens and system fonts. All copy comes from `copy.ts` and is English. Add an original viewfinder-and-pointer SVG icon.

Update `scripts/build.mjs` so the client bundle imports the compiled page-agent text through the `virtual:page-agent-source` esbuild plugin. The client module must not import any Node module.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node scripts/build.mjs && npx vitest run tests/unit/plugin-registration.test.ts tests/unit/guest-lease.test.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/client scripts/build.mjs tests/unit/plugin-registration.test.ts tests/unit/guest-lease.test.ts lib/client.js
git commit -s -m "feat: register annotator tab and browser surface"
```

---

### Task 6: Selection batch, marks, and selection panel

**Files:**
- Create: `src/client/selection-state.ts`, `src/client/SelectionPanel.tsx`, `src/client/SelectionToolbar.tsx`
- Modify: `src/client/AnnotatorTab.tsx`, `src/client/styles.ts`, `src/client/copy.ts`
- Test: `tests/unit/selection-state.test.ts`, `tests/page-agent/marks.spec.ts`

**Interfaces:**
- Consumes: `RawSelection`, `PendingSelection`, `SelectionMark`, `LIMITS`.
- Produces:
  - `emptyBatch(): SelectionBatch` where `SelectionBatch = { items: PendingSelection[]; nextOrder: number }`
  - `addSelection(batch, raw, meta: { id: string; capturedAt: string }): { batch: SelectionBatch; added: boolean; reason?: 'limit' }`
  - `removeSelection(batch, id): SelectionBatch`
  - `setComment(batch, id, comment): SelectionBatch` (cap at 2,000)
  - `clearBatch(batch): SelectionBatch`
  - `marksForUrl(batch, url): SelectionMark[]` (matching full URL, document rects, sorted by order)

- [ ] **Step 1: Write the failing reducer and marks tests**

Reducer tests assert: adding gives order 1 and increments `nextOrder`; order continues 2, 3; a 13th add returns `added: false`, `reason: 'limit'`, and leaves the batch unchanged; remove drops the item; comment text is capped at 2,000; clear resets items and `nextOrder` to 1; `marksForUrl` returns only items whose `page.url` matches and maps to `{ order, scope, rect: documentRect }`.

The page-agent marks test asserts `setMarks` renders the host `data-mark-count` from document rects, `clearMarks` resets it to zero, and pending marks remain after scrolling.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/selection-state.test.ts` and `npx playwright test tests/page-agent/marks.spec.ts`  
Expected: FAIL because the reducer and marks handling do not exist.

- [ ] **Step 3: Implement the selection state and panel**

Keep the batch in `AnnotatorTab` state and pass pick events through `addSelection`. On every batch or page URL change, send the marks for the current URL to the page agent; after injection or navigation, restore marks. A limit rejection shows the English notice `Selection limit reached (12).` `SelectionToolbar` toggles element and region modes and calls the agent; Escape and cancel events disarm the UI. `SelectionPanel` renders the count, Clear, a card per item with number, scope, label, locator hint, comment textarea (`maxLength` 2,000), and remove button. Include the batch footer with a screenshot checkbox (off by default) and disabled action buttons until Task 7. Use accessible names, focus styles, a polite live region for count changes, and scoped CSS using host tokens. The UI strings belong in `copy.ts`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/selection-state.test.ts` and `npx playwright test tests/page-agent/marks.spec.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/client/selection-state.ts src/client/SelectionPanel.tsx src/client/SelectionToolbar.tsx src/client/AnnotatorTab.tsx src/client/styles.ts src/client/copy.ts tests/unit/selection-state.test.ts tests/page-agent/marks.spec.ts dist/page-agent.js
git commit -s -m "feat: add selection batch and panel"
```

---

### Task 7: Prompt insertion and session send

**Files:**
- Create: `src/client/delivery.ts`
- Modify: `src/client/AnnotatorTab.tsx`, `src/client/SelectionPanel.tsx`, `src/client/copy.ts`
- Test: `tests/unit/delivery.test.ts`

**Interfaces:**
- Consumes: `PendingSelection`, `LIMITS`, `formatSelectionContext`, `InputActions`, session prompt and image upload services.
- Produces:
  - `buildQuoteSummary(items: readonly PendingSelection[]): { label: 'Page selection'; body: string; title: string; detail: string }`
  - `addToPrompt(items, inputActions): { ok: true } | { ok: false; reason: 'empty' | 'context-too-large' | 'insert-unavailable' | 'insert-rejected' }`
  - `sendToSession(options): Promise<{ ok: true } | { ok: false; reason: 'empty' | 'context-too-large' | 'session-unavailable' | 'capture-failed' | 'upload-failed' | 'send-failed' }>`
  - `blobFromPngDataUrl(dataUrl: string): Blob` (throws on a non-PNG data URL)

`sendToSession` options: `{ items, currentPageUrl, sessionId, session, fileUpload, includeScreenshot, captureScreenshot?, signal? }`. It formats context with `screenshotIncluded: includeScreenshot` and `currentPageUrl`; if a screenshot is requested, captures a PNG blob before any upload; uploads with `fileUpload.uploadImage(sessionId, blob, 'image/png', 'browser-annotator.png')`; includes `{ type: 'file', receiptId }` in the prompt content before `{ type: 'text', text }`; calls `session.prompt(content, 'queue')`. It sends nothing when any prior step fails.

- [ ] **Step 1: Write the failing delivery tests**

Tests must assert:
- `addToPrompt` with an empty batch returns `empty` and does not call `insertQuote`;
- a context-over-limit batch returns `context-too-large` and does not call `insertQuote`;
- a missing `inputActions` returns `insert-unavailable`; `insertQuote` returning false returns `insert-rejected`;
- success passes the formatted context text and a summary with `label: 'Page selection'`, calls `insertQuote` once, and returns ok;
- `sendToSession` capture failure returns `capture-failed` with no upload or prompt call;
- upload failure returns `upload-failed` with no prompt call;
- session unavailable returns `session-unavailable`; prompt `ok: false` returns `send-failed`;
- success with a screenshot uploads once and passes `[{ type: 'file', receiptId }, { type: 'text', text }]` to `session.prompt`;
- `sendToSession` without a screenshot passes only the text part;
- `blobFromPngDataUrl` converts a small base64 PNG and rejects another media type.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/delivery.test.ts`  
Expected: FAIL because the delivery module does not exist.

- [ ] **Step 3: Implement delivery and wire the actions**

Implement `delivery.ts` with pure, dependency-injected functions. The quote summary is `{ label: 'Page selection', body: <n> + ' item(s)', title: page title or 'Untitled page', detail: host of the redacted URL }`. `Add to prompt` uses the formatted text as the quote text; on success the caller clears the batch. `Send now` captures the screenshot from the webview through a callback in `AnnotatorTab` using `capturePage().toDataURL()` and `blobFromPngDataUrl`, disarms picking first, and ensures pins remain visible before capture. Wire both buttons in the batch footer; disable them while a send is in progress; show an English status or error notice; clear the batch only after success.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/delivery.test.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/client/delivery.ts src/client/AnnotatorTab.tsx src/client/SelectionPanel.tsx src/client/copy.ts tests/unit/delivery.test.ts
git commit -s -m "feat: add prompt insertion and session send"
```

---

### Task 8: Public documentation, guards, and CI

**Files:**
- Create: `README.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CHANGELOG.md`, `scripts/guards-lib.mjs`, `scripts/check-guards.mjs`, `tests/unit/guards.test.ts`, `.github/workflows/ci.yml`
- Modify: `package.json`, `scripts/build.mjs` if needed

**Interfaces:**
- Produces: `npm run check` runs typecheck, guards, build, unit tests, and page-agent tests in that order; `npm run check:guards` scans the repository with reusable functions in `guards-lib.mjs`.

- [ ] **Step 1: Write the failing guard tests and docs checks**

`tests/unit/guards.test.ts` imports `containsCjk`, `forbiddenRuntimeApi`, and `validatePackage` from `scripts/guards-lib.mjs`. Assert that CJK text is detected; a runtime string containing `fetch(` or `WebSocket` is flagged; the package manifest with a `postinstall` script or runtime dependency fails; the real package manifest and runtime files pass.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/guards.test.ts`  
Expected: FAIL because the guard library does not exist.

- [ ] **Step 3: Implement guards, docs, and CI**

Implement `scripts/check-guards.mjs` with repository-relative scanning of runtime (`src`, `lib`) and all tracked text files: reject CJK code points; reject runtime network APIs; reject install lifecycle scripts and runtime dependencies; reject absolute home paths and private-IP URLs; require `lib/index.js`, `lib/client.js`, the manifest, MIT license, and the design/preview docs. It must not contain or rely on a checked-in private deny list.

Write English-only docs:
- `README.md`: purpose, local-only guarantees, supported DSH Desktop 0.3.x and OSes, install from `github:athnect/dsh-browser-annotator`, usage, limitations, privacy, development, tests, license, and the preview image path.
- `CONTRIBUTING.md`: English-only, no-network/no-server, clean-room, DCO sign-off, build/test commands, review expectations.
- `CODE_OF_CONDUCT.md` and `SECURITY.md`: concise English policies; security reports via GitHub Security Advisories without page content, cookies, or credentials.
- `CHANGELOG.md`: 0.1.0 entry.

Add `.github/workflows/ci.yml` with a matrix over `windows-latest`, `ubuntu-latest`, and `macos-latest`: checkout, Node 24, `npm ci`, `npx playwright install chromium`, Linux-only `npx playwright install-deps chromium`, then `npm run check`. Add `check` and `check:guards` scripts to `package.json`; keep `postinstall` and other install hooks absent.

- [ ] **Step 4: Run the checks to verify they pass**

Run: `npm run check`  
Expected: PASS on all three stages locally available; the hosted CI verifies all three operating systems.

- [ ] **Step 5: Commit**

```bash
git add README.md CONTRIBUTING.md CODE_OF_CONDUCT.md SECURITY.md CHANGELOG.md scripts/check-guards.mjs scripts/guards-lib.mjs tests/unit/guards.test.ts .github/workflows/ci.yml package.json
git commit -s -m "docs: add public docs, guards, and three-OS CI"
```

---

### Task 9: Release from GitHub and install into DSH Desktop

**Files:**
- Modify only generated artifacts if the final build changes them: `lib/index.js`, `lib/client.js`
- No new source files.

**Interfaces:**
- Consumes: a clean, green working tree with committed build artifacts.
- Produces: public `main` and tag `v0.1.0` at `github.com/athnect/dsh-browser-annotator`; the plugin installed in the Desktop profile from that GitHub revision.

- [ ] **Step 1: Run the final verification and confirm a clean build**

Run: `npm run check && git status --short`  
Expected: all checks pass and only the committed build outputs are present.

- [ ] **Step 2: Commit any final generated files and tag**

```bash
git add lib
git commit -s -m "chore: finalize v0.1.0 build"
git tag v0.1.0
```

- [ ] **Step 3: Push the public repository**

```bash
git push -u origin main
git push origin v0.1.0
```

- [ ] **Step 4: Install from GitHub into the Desktop profile**

Use the DSH plugin manager with the Git revision from `git rev-parse HEAD`:

```
install_bundle target: git+https://github.com/athnect/dsh-browser-annotator.git#<HEAD>
```

The equivalent user-facing command is `dsh plugin --profile desktop add github:athnect/dsh-browser-annotator`. Confirm the bundle is enabled, the plugin row is active, and the client module loads. Use runtime inspection to confirm the `sidebar.right.pane.tab` registration and no Host routes or listeners were added.

- [ ] **Step 5: Record the release smoke result**

On macOS, open a DSH Desktop conversation, open the new Annotator guide entry, load a local fixture or `https://example.com`, pick an element and a region, add comments, use Add to prompt, and send with the screenshot option off and on. Close the tab and confirm no lease remains. Record which DSH Desktop versions and which of Windows, Ubuntu, and macOS were smoke-tested; CI is the automated cross-OS proof, and manual Desktop smoke results are recorded in the release notes.
