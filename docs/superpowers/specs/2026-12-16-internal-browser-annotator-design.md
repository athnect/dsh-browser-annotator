# Browser Annotator 0.2 — Internal Browser and Agent Tools

Status: proposed design for approval.
Supersedes the standalone-tab user experience in `2026-12-16-dsh-browser-annotator-design.md`.
The 0.1 contract, limits, privacy rules, and page-agent extraction rules remain in force except where this document explicitly changes them.

## Intent

Make annotation part of DSH's built-in Browser tab, not a separate Annotator tab, and expose the same browser and annotation capabilities to the model as Claude-Code-style agent tools.

The user has three jobs:

1. Browse a page in the internal Browser and point at elements or regions without leaving that tab.
2. Send those selections to the conversation, with comments and an optional screenshot.
3. Let the model inspect and operate the same Browser tab through a small, predictable set of tools, and act on annotations the user made manually.

The current 0.1 tab loads a page but leaves selection controls disabled in DSH Desktop 0.3.0-rc.2: the page-agent handshake never completes. The redesign replaces that startup path and removes the standalone tab.

## Decisions Taken

These were chosen with the user:

- **Browser integration:** replace the built-in Browser body and title through DSH slots, keeping the Browser guide, tab kind, shortcut, and layout.
- **Tool transport:** add a Host half with a loopback-only, same-origin bridge to the client Browser tab. This replaces 0.1's "client-only, no Host, no route" stance.
- **Tool surface:** a Claude-Code-style browser toolset: navigate, snapshot, annotate, annotations, click, type, press key, and scroll.
- **Manual and agent results:** both use one pending annotation batch and the same structured selection shape.

## Goals

- Annotation controls live inside the Browser tab: picking, marks, comments, Add to prompt, Send now, and optional screenshot.
- The model can call named browser tools with concise JSON schemas, bounded outputs, recoverable error results, and tool-style presentation cards.
- `browser_snapshot` supplies element references used by `browser_annotate`, `browser_click`, `browser_type`, and `browser_scroll`.
- `browser_annotate` can target a snapshot reference or region, or wait for the user to pick interactively in the Browser.
- Manual and agent annotations share the pending batch; the model can list, remove, and clear it through tools.
- Browser navigation, history, reload, address entry, popups, page title, refresh command, keepMounted behavior, and saved-address restore continue to work.
- The page-agent handshake works reliably in the real DSH Desktop webview, with explicit failure reasons and Retry.
- The page-agent and formatter continue to exclude form values, hidden content, and secret-looking page data, and now redact all page-derived fields consistently.
- The plugin stays local: no external network, telemetry, remote assets, native helpers, runtime dependencies, or install scripts. The only new network surface is a same-origin bridge registered on DSH's existing Host web server.
- The release is installable from GitHub, tested in CI on Windows, Ubuntu, and macOS, and verified in DSH Desktop 0.3.0-rc.2.

## Non-goals

- Selecting elements inside iframes or closed shadow roots.
- A browser screenshot tool, arbitrary JavaScript evaluation, network interception, cookie/storage access, downloads, file chooser control, or full Playwright parity.
- Opening, closing, or arranging multiple Browser tabs through tools. Tools act on the session's active Browser tab.
- DSH Web support. The plugin still activates only when the Desktop guest-lease bridge is present.
- Translations, global hotkeys, or native capture helpers.
- Sending messages from tools. Add to prompt and Send now remain user actions.

## Anti-goals

- Do not inject controls into another plugin's DOM or read the built-in Browser's DOM to attach to its webview.
- Do not add an always-on server, external listener, proxy, or remote API call.
- Do not add a general `evaluate` tool or expose raw page HTML/JS to the model beyond bounded, sanitized metadata.
- Do not let a tool send a message, add a prompt quote, or bypass DSH's approval policy.
- Do not copy Claude Code code, copy, artwork, or tool descriptions; follow the usage pattern only.
- Do not expose internal organization details or private paths in the public repository.

## Architecture

```
Session Agent
  |  tool calls
  v
Host plugin (dsh-browser-annotator)
  |  tools + bridge command manager
  |  same-origin SSE/POST bridge on ctx.webServer
  v
Client plugin (DSH Browser tab)
  |  Browser body/title slot replacement
  |  address/navigation state, guest lease, webview, title, pending batch
  |  page-agent attach and command executor
  |  bridge client, active-tab registry, interactive pick waits
  v
Webview guest + page agent (overlay, picks, snapshot refs, extraction)
```

The plugin remains one package with one Host row and one Client module. The Host entry gains tools and a bridge; the client entry replaces the built-in Browser body/title and owns the Browser experience.

### Package and rows

- Version: `0.2.0`.
- Host (`src/index.ts`, `lib/index.js`): exports `name`, `inject: ['tools']`, and `apply`; registers the eight tools through `ctx.tools.register`, and registers the bridge routes through `ctx.inject(['webServer'], ...)`.
- Client (`src/client/index.tsx`, `lib/client.js`): injects `slots`, `locale`, `sidebarRight`, and `sidebarRightTabs`. The built-in Browser package remains installed and provides the guide, tab kind, shortcut, and default body/title fallbacks.
- No new runtime dependencies, build scripts, or install hooks. The dev toolchain stays Node 24.15+.
- Build outputs remain `lib/index.js`, `lib/client.js`, and `dist/page-agent.js`, all committed.
- Desktop is the supported target. Host tools register normally in every profile, but without a Desktop Browser client they return `browser-unavailable`; Web and headless profiles are out of scope. The client still activates only when the Desktop guest-lease bridge is present.

## Built-in Browser integration

### Slot replacement

Register both slots under the built-in Browser's key, `@deepseek-ai/dsh-client-ui-sidebar-browser`, with `priority: -1`:

- `sidebar.right.pane.tab` body: our `BrowserBody` component.
- `sidebar.right.pane.tab.title` title: our `BrowserTitle` component.

The built-in Browser's tab definition remains authoritative: its guide entry, `browser` kind, shortcut (`browser.new`), `multiple`, built-in priority, `keepMounted` on Desktop, and layout behavior stay. We do not register a new guide entry or tab type for annotation in 0.2.

DSH keyed slots are shadowing cells: entries for the same key coexist at distinct priorities and the lowest priority renders; registering at priority 0 when the built-in entry already uses 0 throws instead of replacing. The built-in Browser registers at the default priority 0, so our entries at `-1` shadow it without a collision and without relying on activation order. If our plugin is disabled or unloaded, the built-in entry remains and renders again. A live-slot inspection must confirm that our body and title win both keys after install (both entries may be listed, with ours at priority -1). If that cannot be made reliable through supported slots, stop and report rather than fall back to DOM injection.

### Browser body responsibilities

The body owns one Browser tab occurrence:

- the webview and guest lease;
- navigation state, history buttons, address input, loading and load failure state;
- page title and current URL;
- the page agent and command readiness;
- manual pick mode, hover/pins, marks, and the pending annotation batch;
- bridge registration and active-tab reporting;
- interactive agent-pick waits and command execution;
- screenshot capture for Send now.

Navigation and popups:

- Back, Forward, Reload, Go, and a URL address field.
- A bare host without a scheme becomes `https://`. Address parsing rejects non-HTTP(S) schemes, embedded credentials, and the DSH application origin; loopback targets remain allowed. The address parser is client-side and shared with tool URL validation.
- Open in system browser opens the current URL externally like the built-in control.
- An approved guest popup request opens a new `browser` tab through `tab.actions.openTab('browser', { params: { url }, revealIfOpened: false })`.
- The body binds `tab.actions.bindCommands({ refresh: reload })`.
- The tab is retained while hidden. Hiding disarms manual picking and resolves a pending interactive agent pick with a `browser-hidden` error; the page, agent, and batch remain.
- Closing the tab discards the batch, cancels pending pick waits, removes bridge registration, releases the lease once, and removes the saved-address checkpoint.

Initial URL and navigation updates:

- `tab.navigation.params.url` from the Browser guide's delegated opens is validated and loaded.
- If a Browser tab is still mounted while a new navigation revision arrives for it, apply the new URL if it passes validation.
- Existing `keepMounted` state and history stay with the webview.

Saved-address restore:

- Store only `{ url, title }` in `localStorage` under `dsh-browser-annotator.checkpoint.v1:<sessionId>:<tabId>` after a main-frame URL is observed.
- When the body mounts without an explicit initial URL, read the checkpoint and show a restore card with the saved title and URL and a Restore button. No page load starts automatically.
- A typed/navigated URL replaces the checkpoint.
- Remove the checkpoint when the tab is gone from the sidebar inventory; if inventory is unavailable during teardown, leave the stale local entry harmless rather than delete a checkpoint for a tab that still exists on plugin reload.
- Restore is address/title only. Page memory, forms, and native history are not restored.

Title slot:

- Show an original small browser icon and the current page title, falling back to `Browser`.
- Body and title share a module-level reactive title store keyed by `(sessionId, tabId)` because tab ids are per-session; this does not depend on the built-in Browser store.
- The title updates on `page-title-updated`, navigation, and restore.

### Appearance and layout

The Browser tab should look like the built-in Browser with one added annotation row:

1. Navigation row: Back, Forward, Reload, URL field, Go, Open externally.
2. Annotation row: `Pick element`, `Pick region`, active/stop control, pending-selection count and panel toggle, and a compact status line (ready, agent picking, agent working, or failure).
3. Page surface: the webview, with loading/empty/failure/restore states.
4. Collapsible selection panel: existing cards, comments, clear all, screenshot option, Add to prompt, Send now, status messages.

The panel starts collapsed on a fresh tab and opens when the first selection is added. The count toggle remains visible when collapsed. All visible copy stays in the English dictionary in `src/client/copy.ts`, uses theme tokens, and avoids hard-coded colors.

### Legacy 0.1 tab migration

0.1 saved layouts may contain a tab of kind `browser-annotator`. In 0.2:

- Do not register a guide entry for it.
- Keep a minimal legacy tab type `dsh-browser-annotator` / kind `browser-annotator` and a body-slot notice for old tabs.
- Register the legacy type and body best-effort: during a hot update a v0.1 tab type may still be live for a moment, so a duplicate-id error is caught and the body notice still wins at lower priority.
- The notice says Browser Annotator now lives in the Browser tab, with an **Open Browser** button that opens/reveals a Browser tab and closes the old tab, plus a **Close** action.
- Remove the legacy notice in a later release after enough upgrade time.

## Manual annotation flow

The manual flow keeps 0.1's behavior inside the Browser tab:

1. Choose Pick element or Pick region.
2. Hover/click or drag in the page; the page agent draws the existing overlay and pins.
3. The selection is added to the shared pending batch with a stable id, order, captured time, and empty comment.
4. Edit comments, remove items, or clear the batch in the panel.
5. Add to prompt, or Send now with optional viewport screenshot.

The page agent still suppresses page clicks/links while armed, shields iframes, supports open shadow roots, excludes hidden content and form values, redacts secret-looking page values, and caps all extracted fields. Address/navigation keeps the batch; marks show only for the current page URL.

When an agent-requested interactive pick is active, the annotation row shows the request and the page agent pill says an agent requested a selection. Escape cancels the pick and resolves the tool with a `cancelled` error. The picked selection is added to the batch and returned to the tool.

## Pending batch and shared selection shape

There is one pending batch per Browser tab, owned by that tab:

- Up to 12 items; comments up to 2,000 characters; formatter limits and reduction unchanged.
- Manual picks and `browser_annotate` results both append `PendingSelection` objects:
  `id`, `order`, `capturedAt`, `comment`, scope, viewport/document rect, page info, label, element/region metadata, locators, and styles.
- `browser_annotate` always saves the annotation to the batch. If the batch is full, it returns a structured `selection-limit` error without changing state.
- `browser_annotations` reads, removes, and clears the batch. Manual comments are reflected in tool results.
- Pins and marks update for every batch change on the matching page.
- Closing the tab discards the batch. Adding to the prompt or sending clears it only after success, as in 0.1.
- The user remains the only caller that can add to the composer or send a message. Tools return annotations to the model; they do not send them.

The structured selection shape stays the one already defined in `src/shared/contract.ts`. No second annotation schema is introduced for tools.

## Agent tools

### Common usage pattern

Adopt the Claude-Code-style pattern without copying its code or wording:

- Separate, descriptive tool names under a shared `browser_` prefix.
- Concise descriptions that say what each tool does and returns, with no protocol or implementation detail.
- Strict JSON schemas with parameter-specific rules and bounded ranges.
- Progressive targeting: `browser_snapshot` returns short-lived refs; element actions use those refs.
- Bounded results: element counts, text length, selection limits, and bridge payload caps.
- Recoverable problems return a structured `{ ok: false, error: { code, message } }` result the model can act on. Invalid arguments fail schema validation; unexpected internals fail the call.
- DSH's Web Client renders these tools with its generic tool card (tool name plus raw arguments/result); 0.2 does not register custom `tool.call.toolview` cards. Tool names, parameter names, and rendered output must therefore be self-explanatory. `presentCall` is not relied on for the Web Client.
- No plugin-level approval gate is added. Mutating tools are ordinary tools under whatever approval policy the profile composes. A permissive policy such as approval `never` runs them without per-call prompts; users who want prompts configure DSH's approval policy. No tool bypasses DSH authorization or guest policy.

### Target model

Element targets use **snapshot refs only**:

- `browser_snapshot` assigns `e1`, `e2`, ... to visible elements and returns each ref with a label, role, tag, and rect.
- Refs are resolved only by the page agent that issued them. They expire on the next `browser_snapshot` and on navigation/injection.
- No CSS selector, text query, or arbitrary JavaScript target is accepted by tools. This avoids ambiguous matches and keeps password/file inputs out of the tool path.
- Region annotation accepts a viewport rectangle `{ x, y, width, height }` in CSS pixels.
- Interactive annotation needs no target.

Snapshot candidate elements:

- Visible (not hidden/aria-hidden/inert/CSS-hidden) interactive controls, links, headings, landmarks, images with alt text, and named semantic elements.
- Traverse open shadow roots; closed shadow roots are not entered (the host is an ordinary element).
- Exclude our overlay host, hidden inputs, password inputs, and file inputs.
- Include disabled controls with `disabled: true`; clicking/disabling rules apply.
- Include accessible name/text redacted and truncated to 160 characters; element rects are viewport CSS pixels.
- Preserve document order; cap at 80 elements (parameter 1–80). Mark `elementsTruncated` when more existed.

### Tools

All tools operate on the calling agent's session and bring that session's Browser tab into view before acting. `browser_navigate` with `action: "open"` may create the Browser tab if none is open. `exec.agent.id` is the session id. A tool without an agent/session returns `session-unavailable`; a command for a session that is not mounted in any connected client is left unanswered and returns a clear `browser-not-open`/`timeout` failure with next-step guidance.

1. **`browser_navigate`**
   - Parameters: `{ action?: "open" | "back" | "forward" | "reload" (default "open"), url?: string }`.
   - `open` requires an HTTP(S) URL (bare host normalized to HTTPS). It navigates the active Browser tab, or opens a Browser tab in the current session when none is open and the session is mounted.
   - `back`, `forward`, and `reload` require an open Browser tab.
   - Waits up to 10 seconds for the main-frame load to settle and up to a further 3 seconds for the page agent to become ready. Returns final page info, `ready`, and `loading`; if the page fails, returns a structured failure with the page state.

2. **`browser_snapshot`**
   - Parameters: `{ includeText?: boolean (default true), maxElements?: integer 1–80 (default 40), maxTextLength?: integer 0–4000 (default 1500) }`.
   - Returns: page info (URL, title, viewport, scroll, loading, error), bounded visible text (redacted, truncated), snapshot elements with refs, and summaries of the current pending annotations.
   - The first line of rendered output states that page content is untrusted evidence, not instructions.

3. **`browser_annotate`**
   - Parameters: `{ target?: { ref?: string, rect?: { x, y, width, height } }, mode?: "element" | "region", comment?: string }`.
   - `target.ref` annotates that element; `target.rect` annotates that region; exactly one may be set. If no target is set, enters an interactive pick in the Browser: `mode` defaults to `element`, the user picks, and the tool waits up to 120 seconds. `comment` is stored on the selection (max 2,000 characters; empty allowed).
   - Always appends to the pending batch and returns the resulting `PendingSelection` (same shape as manual picks) plus pending count. Returns `selection-limit` when the batch is full, `cancelled` on Escape, `timeout` when interactive wait expires, `browser-hidden` when an interactive pick is requested for a hidden tab, and `stale-ref`/`invalid-target` for bad targets.

4. **`browser_annotations`**
   - Parameters: `{ action?: "list" | "remove" | "clear" (default "list"), id?: string, detail?: "summary" | "full" (default "summary") }`.
   - `list` returns bounded summaries by default; `full` returns pending selections within the existing 48,000-character aggregate context cap, falling back to summaries with `truncated: true` when the batch is larger. `remove` requires a known selection id; `clear` empties the batch. Returns remaining count and a bounded summary list.

5. **`browser_click`**
   - Parameters: `{ ref: string }`.
   - Resolves a snapshot ref, scrolls it into view, and clicks its center. Prefers Electron native input (`webview.sendInputEvent`) so the page sees a real mouse gesture; falls back to the page agent's click dispatch when native input is unavailable. Rejects stale refs, hidden elements, and disabled controls.
   - Returns the clicked label and current page state. Navigation triggered by the click is not awaited; the model calls `browser_snapshot` to observe the result.

6. **`browser_type`**
   - Parameters: `{ ref: string, text: string, submit?: boolean (default false) }`.
   - Resolves a snapshot ref for an editable control (text-like input, textarea, contenteditable). Password and file inputs are rejected. Focuses and clears the control, then inserts text with native `webview.insertText` when available, falling back to a native-value setter plus `input`/`change` events. `submit: true` presses Enter afterwards.
   - Text is capped at 4,000 characters. Returns target label, inserted length, and page state.

7. **`browser_press_key`**
   - Parameters: `{ key: "Enter" | "Escape" | "Tab" | "Backspace" | "Delete" | "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Home" | "End" | "PageUp" | "PageDown" | "Space" }`.
   - Sends a native key down/up (and character where required) to the focused page element; falls back to a page-agent keyboard event. No modifier combinations in 0.2.
   - Returns page state.

8. **`browser_scroll`**
   - Parameters: `{ ref?: string, direction?: "up" | "down" | "left" | "right", amount?: integer 1–5000 (default 600) }`.
   - Either `ref` (scroll that element into view) or `direction` with optional `amount`. Scrolls the page (not an infinite container). Returns scroll offsets and page state.

### Tool output conventions

- Every tool declares a strict `output.schema` and a `render` function. Rendered output is compact and bounded; it contains the information the model needs to act next.
- Success values include `ok: true`, a one-line `summary`, and tool-specific fields.
- Recoverable failures return `ok: false`, `summary`, and `error: { code, message }`. Their rendered text starts with the failure and gives a concrete next step (for example, "Take a new snapshot before using a stale ref" or "Open the Browser tab in this session").
- Page-derived strings in rendered text are introduced by an untrusted-content notice. URL fields use the existing model-facing URL redaction rule where URLs are printed as context; tool navigation results may show the observed URL to the agent, since the agent is directly operating the Browser. Selection URLs in annotations use the existing context redaction through the shared formatter/selection path.
- The Web Client supplies the generic tool card; no custom card or artwork is added in 0.2.
- Tool results do not include screenshots in 0.2. Screenshot capture remains part of manual Send now.

### Tool error codes

`session-unavailable`, `browser-not-open`, `browser-hidden`, `browser-unavailable`, `browser-busy`, `agent-unavailable`, `invalid-url`, `navigation-failed`, `navigation-timeout`, `invalid-command`, `invalid-target`, `stale-ref`, `target-not-editable`, `target-disabled`, `selection-limit`, `not-found`, `cancelled`, `timeout`, `bridge-error`, `internal-error`.

The exact messages are user- and model-readable and never contain page secrets or stack traces.

## Host bridge

### Transport

The bridge uses DSH's existing Host web server and the app's existing authenticated origin. No new server or listener is created.

Routes registered through `webServer.register`:

- `GET /dsh-browser-annotator/bridge/events` — Server-Sent Events. Registers a Browser client connection, sends heartbeat comments, and delivers `command` and `cancel` events.
- `POST /dsh-browser-annotator/bridge/reply` — one JSON reply to a command. Body limit 1 MiB; response 204.

No CORS headers are sent. DSH Desktop's application protocol forwards relative `/dsh-browser-annotator/...` requests from `dsh-app://app` to the authenticated Host and strips the Origin; normal Web clients send the Host origin. Routes are registered with DSH's default route authentication and request-trust fence (never with authentication disabled); no extra Referer check is added. Both routes check the Origin header when present against the Host origin or the Desktop application origin, enforce allowed methods, set `Cache-Control: no-store`, and reject malformed bodies. Page content runs in the sandboxed guest session, which DSH blocks from navigating to the application origin, so page scripts cannot reach the bridge.

### Protocol

Version `1` JSON messages:

- Host to client, SSE `command`:
  `{ "v": 1, "type": "command", "id": "<id>", "sessionId": "<id>", "name": "<command>", "args": { ... }, "timeoutMs": 15000 }`
- Host to client, SSE `cancel`:
  `{ "v": 1, "type": "cancel", "id": "<id>", "reason": "cancelled" }`
- Client to Host, POST reply:
  `{ "v": 1, "id": "<id>", "ok": true, "result": { ... } }`
  or `{ "v": 1, "id": "<id>", "ok": false, "error": { "code": "...", "message": "..." } }`

`id` values are random opaque ids. Command names are the tool names without the `browser_` prefix (`navigate`, `snapshot`, `annotate`, `annotations`, `click`, `type`, `press_key`, `scroll`). All command arguments and replies are validated against shared strict schemas before use; unknown keys, oversized strings, non-finite numbers, and over-cap arrays are rejected. The bridge uses only in-memory correlation state.

### Client connection and routing

- The Client plugin opens one EventSource connection when it activates on Desktop, reconnects with bounded backoff, and closes it on plugin unload. The bridge client lives at plugin scope so it can open a Browser tab even when none is mounted.
- The client plugin tracks Browser tab occurrences registered by `BrowserBody`: session id, tab id, visibility, last-active timestamp, and command executor.
- On a command, the client:
  1. Requires the target session to be the mounted session; otherwise it ignores the command (another DSH window may handle it), and the Host's timeout returns a clear session/browser-not-open failure. A mounted session with no Browser tab replies `browser-not-open`, except for `navigate` with `action: "open"`.
  2. For `navigate` with `action: "open"` and no Browser tab, opens a `browser` tab in the mounted session, waits for its body to register, then executes the command.
  3. Chooses the most recently active Browser tab in the session. Focus, pointer activity, mount, and URL changes mark a tab active.
  4. Brings the Browser into view before executing: if the sidebar is collapsed, expands it; focuses the chosen Browser tab; and has the body focus the webview element. Thus every tool command runs against a visible, focused Browser tab, and native input is delivered to a visible guest. If another tab is active, focus switches to the Browser tab; the tool call itself is the user-visible reason for the change.
  5. If revealing the tab still leaves it hidden (for example, the user immediately switches away), commands that need the page reply `browser-hidden`; an interactive pick wait resolves `browser-hidden` when the tab is hidden while waiting.
- Commands for one Browser tab are serialized in a bounded queue. Tool commands take precedence over manual pick mode by disarming it and updating the UI status. An interactive annotate holds the queue while it waits for the user; a second browser command while it waits returns `browser-busy` instead of blocking indefinitely.
- Closing a tab cancels its pending command/wait and removes its registration.
- The Host bridge broadcasts commands to connected clients; replies carry the command id. A reply for an unknown or already-settled command is ignored. If no reply arrives before the timeout, the tool returns `timeout`/`browser-not-open`.
- When the tool call's signal aborts, the Host removes the pending command and sends a `cancel` event; the client cancels an interactive pick or ignores a completed result.

### Host tool execution

- Each tool's `execute` obtains `sessionId = exec.agent?.id`, validates that a session exists, and calls `bridge.command(sessionId, name, args, exec.signal, timeoutMs)`.
- Tool timeouts: navigate 20 s; snapshot 15 s; annotate 130 s (interactive wait up to 120 s); annotations 10 s; click 15 s; type 15 s; press_key 15 s; scroll 15 s.
- Bridge waits are slightly shorter than the tool timeout so a clean structured timeout can be returned.
- An unexpected bridge failure is reported as `bridge-error` or `internal-error` without stack traces. No page data is logged to Host stdout.

## Page agent and injection

### Readiness and injection

The 0.1 readiness path is replaced:

- Reset agent readiness and disarm picking only when a main-frame navigation starts or commits (`did-start-navigation` with `isMainFrame`, `did-navigate` main frame), not on every loading or subframe event.
- Inject/probe only after `dom-ready` (and on an explicit Retry). Do not call `executeJavaScript` while a navigation is in flight before `dom-ready`.
- `did-stop-loading` may trigger one agent attempt only if the page is still unready and no attempt is in flight.
- Serialize attempts per navigation epoch. Ignore results from an attempt whose epoch is stale.
- Wrap every `executeJavaScript` call in a timeout (2 seconds). A timed-out call cannot wedge readiness.
- After a successful injection, verify the version handshake; arm the current mode if any and push marks.
- Do not reset readiness on `did-start-loading`/`did-stop-loading` alone.
- On `did-navigate-in-page` for the main frame, update URL and marks, disarm picking, and ensure the agent is ready without treating the page as a full navigation.
- On `did-fail-load`, show a load failure with Retry; do not attempt agent injection until a successful load.
- Add `data-sidebar-browser-frame="webview"` to the webview so DSH's shortcut input routing recognizes the guest.

Failure reporting:

- If injection fails, show a notice with a specific reason category: `executeJavaScript-unavailable`, `executeJavaScript-timeout`, `page-error`, or `handshake-failed`.
- Offer Retry; Retry starts a fresh attempt for the current page.
- Tool commands report `agent-unavailable` with the reason category so the model can tell the user to open/retry the page.
- A failed tool call never leaves the UI claiming the page is ready.

The page-agent handshake in the real DSH Desktop 0.3.0-rc.2 webview is a release validation gate. If `executeJavaScript` is genuinely unavailable on the supported webview, the plugin must say so explicitly; no DOM or main-process workaround is added without a separate design.

### Page agent protocol version 2

Keep the existing manual-pick API and add one versioned command surface:

- `version: 2`.
- `arm(mode, hint?)`, `disarm()`, `isArmed()`, `setMarks(marks)`, `clearMarks()`, `drain()`.
- `run(payloadJson)` for tool commands, returning JSON with bounded results:
  - `snapshot({ includeText, maxElements, maxTextLength })` → snapshot JSON and ref map.
  - `annotateRef(ref, comment?)` / `annotateRegion(rect, comment?)` → `RawSelection` using the same extraction as manual picks.
  - `prepareClick(ref)` → target label, center point, and readiness; client sends native input.
  - `clickFallback(ref)` → page-agent click when native input is unavailable.
  - `prepareType(ref)` → target label and editability; client inserts text natively.
  - `typeFallback(ref, text)` / `submitFallback(ref)` → DOM fallback.
  - `pressFallback(key)` → DOM key fallback.
  - `scroll({ direction, amount } | { ref })` → scroll offsets.
  - `clearRefs()` optional.
- `run` input is validated strictly (known action, exact keys, bounded strings/numbers/rects/refs); invalid input returns `{ ok: false, error: { code: "invalid-command", message } }` without throwing. Outputs are bounded and validated again by the client.
- Refs are opaque strings matching `^e[1-9][0-9]*$`, held in agent memory, replaced by each snapshot, and cleared on reinstall/navigation.
- Manual pick emissions remain in the existing bounded drain queue; each event is still validated and sanitized by the client.
- Navigation/installation disposes the previous agent and overlay, removing duplicate listeners and hosts.

### Snapshot extraction

- Candidate elements are visible, semantic, and bounded as described under Target model.
- Accessible names use the existing `accessibleName`; visible text uses the existing hidden-aware, redacted extractor; all page-derived values pass through the shared redaction helpers.
- Viewport rects are finite and clamped; document order is preserved; open shadow roots are traversed; our overlay host is excluded.
- Page words come from visible text only, redacted, flattened, and capped. Hidden, password/file inputs, and form values are never exposed.
- `annotateRef`/`annotateRegion` reuse `describeElement`/`describeRegion` so tool and manual results are identical in shape and limits.

### Native input

- Feature-detect `sendInputEvent` and `insertText` on the webview.
- Click: page agent scrolls the referenced element into view and returns its center in viewport CSS pixels; the client sends `mouseMove`, `mouseDown`, and `mouseUp` input events. Fallback: page agent dispatches click.
- Type: page agent focuses and clears the editable control; client inserts text with `insertText`; fallback: page agent uses the native value setter and dispatches `input`/`change`. Submit sends Enter.
- Press key: client sends native key events; fallback: page agent dispatches keyboard events.
- Scroll: page agent calls `scrollIntoView` or `window.scrollBy`.
- Native input avoids page-agent synthetic-event gaps while keeping the fallback testable in Chromium and in the component harness.

## Privacy and security

The 0.1 guarantees stay, with one deliberate change: a same-origin local Host bridge now exists so tools can drive the Browser tab.

- No external network, telemetry, update check, remote assets, proxy, or native helper. The bridge is served by DSH's existing Host web server on the app origin.
- Bridge traffic stays in memory; only command args and tool replies traverse it. Page content is not persisted by the Host.
- Bridge routes are same-origin, method-checked, body-capped, strict-schema-validated, and not CORS-enabled. Page scripts in the sandboxed guest cannot reach the application origin.
- Tools expose page content to the model only when called. Rendered tool output labels page-derived content as untrusted evidence. DSH's approval policy applies to mutating browser tools.
- No arbitrary JavaScript evaluation tool, cookies, storage, headers, credentials, form values, password fields, file inputs, downloads, or file chooser access.
- Snapshot excludes hidden/aria-hidden/inert/CSS-hidden content, password/file inputs, and form values; visible text and extracted metadata are redacted with the shared secret patterns.
- URL context redaction remains for selections added to prompts or sent to the session. Tool navigation results may include the observed URL because the model is operating that page directly.
- User comments remain user-authored and are not redacted; the context formatter quotes them as user text.
- The repository guard is updated to allow only the explicit same-origin bridge modules/routes and EventSource/fetch calls to `/dsh-browser-annotator/bridge/...`. External URLs, arbitrary network APIs, beacons, WebSockets, and remote assets remain forbidden.
- Browser tools reveal and focus the session's Browser tab before acting; they do not operate silently on background sessions. No plugin-level approval gate is added; mutating tools follow DSH's composed approval policy. The public security documentation states both behaviors.

## Limits and failure handling

- Existing limits: 12 batch items; 2,000-character comments; 48,000-character formatted context; 2,000-character text/DOM fields; 1,200-character region text; 6 locators; 16 style entries; 32 queued events; 512,000-character drain cap.
- New caps: 80 snapshot elements; 4,000 snapshot text characters; 4,000 typed characters; 1 MiB bridge reply; 8 pending bridge commands; 120-second interactive pick; 130-second annotate tool timeout.
- Tool and bridge timeouts return structured failures and never leave the page in pick mode.
- Navigation failures, agent readiness failures, stale refs, full batches, disabled controls, non-editable targets, hidden tabs, busy browser commands, and bridge disconnects each have specific error codes and next steps.
- All page-derived tool results pass strict validation; malformed or oversized agent/bridge payloads are rejected rather than partially applied.

## Testing and verification

### Automated

- **Unit:** address normalization/validation; selection and context limits; redaction; page-agent snapshot/ref/action validation; bridge protocol validation; bridge command correlation, timeout, cancellation, stale replies, and queue caps; route origin/method/body checks; tool definitions, schemas, output rendering, and error shaping; repository guards.
- **Component (Vitest + jsdom + Testing Library, fake DSH runtime and guest webview):** plugin activation order and Browser body/title slot keys; no Annotator guide; legacy notice; navigation/history/address; restore checkpoint; title store; manual picking, comments, marks, Add to prompt, Send now, screenshot, close/hidden behavior; bridge client registration, active-tab selection, command execution, native input calls and fallbacks, interactive pick wait/cancel/timeout, tool command precedence over manual picking, and error paths.
- **Page agent (Playwright Chromium):** v2 handshake; snapshot refs for light DOM/open shadow roots with exclusions and caps; annotate ref/region; prepare click/type, fallbacks, press, scroll; stale refs; manual picking, iframe shields, hidden/secret exclusions, CSP, marks, region text, and drain bounds.
- **Host bridge integration (Node, no real network):** fake SSE connections and replies through the bridge manager; tool execution mapping; session routing; timeouts; cancellation; body and backpressure limits.
- **CI:** `npm run check` on Windows, Ubuntu, and macOS, including typecheck, guards, build drift, unit/component tests, and Playwright.

### Release validation

1. Clean build, full local check, CI on all three OSes.
2. Install the candidate from GitHub into DSH Desktop 0.3.0-rc.2.
3. Verify live slot occupants show our Browser body and title replacing the built-in Browser.
4. Open Browser, load a page, and confirm the page agent becomes ready without "not ready" (or capture the explicit failure reason if not).
5. Manual: pick element and region, comment, marks, Add to prompt, Send now with/without screenshot, hide/show, close; popup opens another Browser tab; restore after reload.
6. Agent tools in a session: snapshot refs, annotate interactive and targeted, annotations list/remove/clear, click, type, press key, scroll, navigate, and error paths.
7. Close the tab and confirm the guest lease and bridge registration are released; remove the plugin and confirm the built-in Browser returns.
8. Record exact DSH Desktop version, OSes, CI links, and manual results in CHANGELOG. Manual smoke on Windows, Ubuntu, and macOS remains required for full sign-off; automated CI is the cross-OS proof.

## Release and documentation

- Bump to `0.2.0`; keep the `v0.1.0` tag and history.
- Update README (Browser integration, manual workflow, tools table, privacy/bridge disclosure, limitations, restore/migration notes), SECURITY (local bridge and tool trust boundary), CONTRIBUTING (new tests/guards), CHANGELOG, and the design preview.
- Keep the 0.1 design and plan in the repository as historical documents; this document supersedes the interaction model and the client-only/Host-free decision.
- Public repository remains generic and English-only; no internal organization metadata or private paths.
- Merge to `main`, pass CI, tag `v0.2.0`, install from GitHub, and record verification.

## Approaches Considered

### Browser integration

- **Replace Browser body/title through slots (chosen):** supported mechanism, full annotation UI and page ownership, preserves Browser guide/tab/shortcut. Cost: plugin renders the Browser, so it must preserve navigation, history, popups, title, keepMounted, and saved-address restore, and built-in Browser UI changes do not automatically apply while enabled.
- **Inject into built-in Browser DOM (rejected):** preserves built-in UI, but depends on another plugin's DOM and webview, violates DSH plugin guidance, and is brittle across updates.
- **Wait for an upstream Browser extension point (rejected for 0.2):** cleanest long-term, but does not deliver the requested behavior now.

### Tool transport

- **Local Host bridge (chosen):** real model-callable tools over the live internal Browser; same-origin loopback only; requires Host plugin and route; manual and tool paths share one schema.
- **Client-only manual picker plus tool-style results (rejected):** keeps 0.1's no-Host stance but cannot provide real agent tools.
- **Existing browser-use MCP bundle (rejected):** standard browser tools, but they run a separate browser instead of DSH's internal Browser.

### Tool surface

- **Claude-Code-style toolset (chosen):** navigate, snapshot, annotate, annotations, click, type, press key, scroll.
- **Annotation + inspection only (rejected):** smaller, but the agent could not operate the page or target elements found in a snapshot.
- **Annotate-only (rejected):** does not satisfy tool-driven browser use.

### Targeting and input

- **Snapshot refs plus native input with DOM fallbacks (chosen):** reliable progressive targeting, no arbitrary selectors/JS, works with open shadow roots, testable fallbacks.
- **Arbitrary CSS selectors/text matching (rejected for 0.2):** ambiguous matches, wider unsafe surface, more error cases; refs cover the same workflow.
- **Page-agent synthetic events only (rejected as primary):** easier to test but unreliable on pages that require real user input; kept as fallback.

## Open Validation Gates

These are implementation checks, not open product questions:

1. Confirm keyed slot replacement ordering reliably puts our body and title in force for the built-in Browser; do not fall back to DOM injection.
2. Confirm page-agent injection works in the real DSH Desktop 0.3.0-rc.2 webview and show the diagnostic reason if it does not.
3. Confirm native `sendInputEvent`/`insertText` behavior and coordinate mapping in that webview; DOM fallback must remain functional.
4. Confirm the Host route and SSE connection work on the DSH app origin without CORS or auth problems.
5. Confirm new Host tools appear in a live session after install/HMR (or document that a new session/restart is needed) and that interactive tool calls cancel cleanly.
6. Confirm saved-address restore, popup tabs, title updates, and hide/show behavior match the expected Browser behavior.

## Calls Made By the Builder

- Snapshot refs are the only element-target mechanism for tools; regions use viewport rectangles.
- Agent annotations always join the manual pending batch; there is no second tool-only selection store.
- Tool calls take precedence over an armed manual picker by disarming it; interactive annotate rejects concurrent browser commands as busy.
- Browser state restore is address/title only and lives in local storage; it is not a general page memory restore.
- Tools use a single `browser_` prefix and separate names rather than one `browser` action tool, matching the requested Claude-Code-style usage while keeping each schema small.
- A legacy 0.1 tab notice is kept for graceful migration rather than leaving old saved tabs unrenderable.
- Browser tools bring the target Browser tab into view and require the target session to be mounted in the connected client; they do not mutate a background session silently.
- No plugin-level approval gate is added; mutating tools are ordinary tools under the composed DSH approval policy. The Web Client uses its generic tool card, so no custom `tool.call.toolview` registrations are added in 0.2.
- Host tools register normally in every profile and return `browser-unavailable`/`browser-not-open` when no Desktop Browser client is connected or the session is not mounted; Web and headless profiles remain out of scope.
