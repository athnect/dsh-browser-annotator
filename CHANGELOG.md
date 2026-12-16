# Changelog

All notable changes to Browser Annotator are recorded here. The project follows semantic versioning.

## [0.2.0] - 2026-12-16

### Added

- Built-in Browser integration: the plugin replaces the Browser body and title through keyed DSH slots at priority `-1`, keeping the Browser guide entry, `browser` tab kind, `browser.new` shortcut, layout, and `keepMounted` behavior. Disabling the plugin restores the built-in Browser.
- An annotation row and collapsible selection panel inside the Browser tab, with page readiness, agent-requested pick state, selection count and panel toggle, **Pick element**, **Pick region**, **Stop picking**, comments, numbered pins, **Add to prompt**, **Send now**, and opt-in viewport screenshots.
- Browser navigation/history/address handling, open externally, approved popup tabs, refresh command binding, page title in the Browser tab, and address/title restore without auto-loading.
- Eight agent tools: `browser_navigate`, `browser_snapshot`, `browser_annotate`, `browser_annotations`, `browser_click`, `browser_type`, `browser_press_key`, and `browser_scroll`.
- A local same-origin Host bridge on DSH's existing web server (`/dsh-browser-annotator/bridge/events` SSE and `/dsh-browser-annotator/bridge/reply` JSON) with strict command/reply validation, a 1 MiB reply cap, and an 8-command pending cap.
- Page agent API version 2 with `run` commands for snapshot refs, element/region annotate, click/type/press fallbacks, native-input preparation, and scrolling. The manual pick event envelope stays v1.
- Shared pending batch between manual picks and agent annotations, plus interactive tool picks that wait up to 120 seconds for a user selection.
- Native Browser input through `sendInputEvent` and `insertText` when the guest exposes them, with page-agent fallbacks for click, type, submit, and key presses.
- A legacy migration notice for 0.1 **Annotator** tabs with **Open Browser** and **Close** actions. No new Annotator tab type or guide entry is registered.
- Browser title store keyed by `(sessionId, tabId)`, safe address parsing, and a per-session/tab address/title checkpoint store.
- Unit, React component, and Playwright coverage for the Browser takeover, readiness state machine, bridge/router, tool commands, interactive picks, native input, snapshot refs, annotations, and page actions.

### Changed

- The Host row is now active and registers tools and bridge routes instead of mounting an empty plugin.
- The v0.1 standalone Annotator tab body and guide entry are replaced by the Browser body/title takeover and the legacy notice.
- The selection toolbar's stop control is labeled **Stop picking**; the selection panel starts closed and opens on the first selection, with the selection count button toggling it.
- Page-agent readiness now injects only after `dom-ready`, ignores `did-start-loading` for readiness, uses a per-navigation epoch, applies a 2-second `executeJavaScript` timeout, and exposes specific failure reasons with **Retry**.
- Agent tool calls disarm an armed manual picker and bring the Browser tab into view before acting. Tools share the pending batch but never send messages or add composer quotes.
- The Host tools are registered in every profile but return clean `browser-unavailable`/`browser-not-open` failures when no Desktop Browser client is connected.

### Removed

- The 0.1 standalone **Annotator** tab type and its guide entry. Existing 0.1 tabs render the migration notice instead.

### Security

- Added one local same-origin bridge on DSH's existing authenticated web server. Routes use DSH's default route authentication and request-trust fence, check `Origin` when present against the Host or `dsh-app://app`, send no CORS headers, cap reply bodies, and validate commands/replies/results strictly.
- No plugin approval prompt is added. Mutating browser tools are ordinary DSH tools under the composed approval policy; permissive profiles such as approval `never` run them without per-call prompts. This behavior is documented in the README and SECURITY.
- Agent tools use snapshot refs and viewport rectangles only: no CSS selector, JavaScript evaluation, cookie, storage, header, credential, download, file chooser, or form-value tool. Password, file, hidden, `aria-hidden`, `inert`, CSS-hidden, and zero-area elements are excluded from snapshots; page content is bounded and redacted.
- Browser tools reveal and focus the target Browser tab and require the target session to be mounted; interactive picks resolve `browser-hidden` when the tab is hidden while waiting.
- Repository guards allow `fetch` and `EventSource` only in `src/client/bridge.ts` and its generated `lib/client.js`; external URLs and all other runtime network APIs remain forbidden.

## [0.1.0] - 2026-12-16

### Added

- A plugin-owned **Annotator** right-sidebar tab type for DSH Desktop, registered without taking over the built-in Browser.
- A local browser surface backed by the DSH Desktop guest-lease bridge, with Back, Forward, Reload, URL validation, and approved popup handling.
- A page agent for element and region picking, click suppression (including iframe shielding), Escape cancellation, hover highlighting, numbered pins, and document-anchored marks.
- Structured selection context: redacted URLs, stable locator candidates, sanitized DOM excerpts, computed-style allow-list, accessible names, bounded visible text, and bounded region text.
- A selection batch with up to 12 items, per-item comments, a polite live count, and the shared 48,000-character context limit with deterministic reduction and refusal.
- **Add to prompt** through DSH's existing composer quote action and **Send now** through DSH's existing session prompt API.
- Opt-in viewport screenshot on **Send now**, uploaded through DSH's existing image upload service.
- English-only copy, an MIT license, unit tests, React component tests with a fake DSH runtime and guest bridge, Playwright page-agent tests, repository guards, a build-drift gate, and a three-OS CI workflow.
- Public design documentation and preview assets under `docs/`.

### Security

- No plugin server, listener, proxy, custom Host route, runtime dependency, install script, telemetry, update check, or runtime network API.
- Page content is treated as untrusted evidence; hidden, `aria-hidden`, `inert`, and CSS-hidden subtrees are skipped; form values and passwords are excluded; secret-looking tokens and assignments are redacted in the page agent and centrally in the context formatter and quote summary.

### Verification

- **Automated, local (macOS, Node.js 24.15.0):** `npm run check` passed: TypeScript, repository guards, 80 Vitest unit and React component tests, 21 Playwright Chromium tests, and the committed build-artifact drift check.
- **Three-OS CI:** GitHub Actions run [49791041507](https://github.com/athnect/dsh-browser-annotator/actions/runs/49791041507) passed on Windows, Ubuntu, and macOS for code commit `0f2ca57`.
- **Install/registration smoke:** installed from GitHub into DSH Desktop 0.3.0-rc.2 on macOS at code commit `0f2ca57`; the client plugin loaded and registered the active `sidebar.right.pane.tab` occupant `dsh-browser-annotator`.
- **Interactive UI smoke:** open page, pick element/region, comment, Add to prompt, Send now with and without a screenshot, and tab-close cleanup have not yet been recorded manually on a target OS; this remains release validation for Windows, Ubuntu, and macOS.
