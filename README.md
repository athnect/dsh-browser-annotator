# Browser Annotator for DeepSeek Harness Desktop

Browser Annotator is a local-only plugin for DeepSeek Harness (DSH) Desktop. It puts annotation controls inside DSH's built-in **Browser** tab, and exposes the same browser and annotation capabilities to the agent through eight Claude-Code-style tools. Manual selections and agent annotations share one pending batch, one selection schema, and one context formatter.

Browser Annotator is a community plugin. It is not an official DeepSeek product.

![Browser Annotator design preview](docs/assets/design-preview.png)

## What it does

- Replaces the built-in Browser body and title through DSH slots while keeping the Browser guide entry, `browser` tab kind, `browser.new` shortcut, layout, and `keepMounted` behavior. Disable the plugin and the built-in Browser is back.
- Adds an annotation row and a collapsible selection panel to the Browser tab: navigation, address bar, open externally, **Pick element**, **Pick region**, **Stop picking**, selection count, comments, marks, **Add to prompt**, **Send now**, and an opt-in viewport screenshot.
- Preserves navigation, history, reload, approved popups, page title, the tab refresh command, hide/show behavior, and address/title restore.
- Registers eight Host tools for the agent: `browser_navigate`, `browser_snapshot`, `browser_annotate`, `browser_annotations`, `browser_click`, `browser_type`, `browser_press_key`, and `browser_scroll`.
- Serves a local same-origin bridge on DSH's existing Host web server so the tools can drive the Browser tab you are looking at. No external network, telemetry, remote assets, runtime dependencies, or install scripts are added.
- Shows a short migration notice for old 0.1 **Annotator** tabs; they can open the Browser tab and close themselves.

## Requirements

- DSH Desktop 0.3.x. Verified against DSH Desktop 0.3.0-rc.2 with the Desktop browser guest-lease bridge at protocol version `1`.
- Windows, Ubuntu, or macOS. CI runs the automated suite on all three; manual smoke target order is Windows, Ubuntu, then macOS.
- Node.js 24.15 or later for development and tests.
- The plugin is installed from GitHub. No npm package is published.

Outside DSH Desktop, or when the Desktop browser bridge is absent, the client plugin registers no UI. Host tools are registered in every profile but return a clean `browser-unavailable` (or related) error when no Desktop Browser client is connected.

## Install

From a DSH build with the plugin CLI:

```sh
dsh plugin --profile desktop add github:athnect/dsh-browser-annotator
```

To pin this release:

```sh
dsh plugin --profile desktop add github:athnect/dsh-browser-annotator#v0.2.0
```

If your DSH build installs plugins through its plugin manager, add the same target to the desktop profile. Restart or reload DSH Desktop if the Browser changes do not appear immediately.

The public repository is [github.com/athnect/dsh-browser-annotator](https://github.com/athnect/dsh-browser-annotator).

After installing, open or reload a session and open the built-in **Browser** tab. Old 0.1 **Annotator** tabs show an "Open Browser" notice.

## Manual workflow

1. Open the built-in **Browser** tab, enter an `http://` or `https://` address, or a bare host such as `example.com`, and press **Go**.
2. Use **Pick element** or **Pick region** on the page. Picking stays active after a selection so you can pick more; it stops when you choose **Stop picking**, press `Escape`, hide the tab, or navigate.
3. Open the count button in the annotation row to show the selection panel. Add a comment to each item if useful.
4. Choose **Add to prompt** to quote the batch into the composer draft, or **Send now** to send one user message through DSH's session prompt API.
5. Check **Include screenshot** before **Send now** to attach one viewport screenshot of the current page. Screenshots are off by default and are never taken by agent tools.
6. Use **Open externally** in the navigation row to open the current page in the system browser, like the built-in Browser control.

The annotation row also shows page readiness and agent-requested pick state. When the page agent cannot start, the Browser reports a specific reason (`executeJavaScript-unavailable`, `executeJavaScript-timeout`, `page-error`, or `handshake-failed`) with a **Retry** action.

The tab keeps its page, guest lease, marks, and pending batch while hidden or while the sidebar is collapsed. A hidden tab disarms picking. Closing the tab releases the lease, removes its bridge registration, and discards the batch.

## Agent tools

All eight tools operate on the calling agent's session. A tool command brings that session's Browser tab into view, expands the sidebar when collapsed, and focuses the tab before acting. The target session must be mounted in the connected DSH window; otherwise the command is not run and fails with a clear timeout or browser-not-open error.

| Tool | What it does |
| --- | --- |
| `browser_navigate` | Opens a URL or goes back, forward, or reloads. Waits for the page and agent to become ready. |
| `browser_snapshot` | Returns page info, a bounded text excerpt, up to 80 visible semantic/interactive elements with short-lived refs (`e1`, `e2`, ...), and pending annotation summaries. |
| `browser_annotate` | Adds a pending annotation from a snapshot ref, a viewport rectangle, or an interactive pick. |
| `browser_annotations` | Lists, removes, or clears the shared pending batch. `detail: "full"` returns full selections within a bounded budget. |
| `browser_click` | Clicks a snapshot ref using native input when available, with a DOM fallback. |
| `browser_type` | Types into a snapshot ref using native `insertText` when available, with a page-agent fallback; optionally submits with Enter. |
| `browser_press_key` | Presses an allowlisted key (`Enter`, `Escape`, `Tab`, `Backspace`, `Delete`, arrow keys, `Home`, `End`, `PageUp`, `PageDown`, `Space`). |
| `browser_scroll` | Scrolls by direction and amount, or brings a snapshot ref into view. |

Typical flow:

1. `browser_snapshot` returns refs for the current visible page.
2. Call `browser_click`, `browser_type`, `browser_annotate`, or `browser_scroll` with a ref from that snapshot.
3. Refs expire on the next snapshot or navigation. Take a new snapshot before using a ref again.
4. Call `browser_annotations` to inspect or trim the pending batch.

Interactive annotation: call `browser_annotate` without a `target`. The tool waits for you to pick in the Browser tab (up to 120 seconds), adds the pick to the same pending batch as manual selections, and returns it. Press `Escape` or cancel the tool call to end the wait. Annotation text you type in the panel is visible to the agent only after the tool returns or the agent lists annotations.

Agent annotations join the same pending batch as manual picks. Tools never choose **Add to prompt** or **Send now**, never send messages, and never add a composer quote. Those stay user-only.

The Web Client displays these tools with DSH's generic tool card. Version 0.2 adds no custom `tool.call.toolview` cards.

### Approval policy

Browser Annotator adds no plugin-level approval prompt. Mutating tools (`click`, `type`, `press_key`, `scroll`, `annotate`, and clearing annotations) are ordinary DSH tools under whatever approval policy the profile composes. A permissive policy such as approval `never` runs them without per-call prompts; configure DSH's approval policy if you want prompts or denials. Tools do not bypass DSH authorization or the guest sandbox.

## Privacy and trust boundary

- **One local bridge.** The only plugin network surface is a same-origin bridge registered on DSH's existing Host web server at `/dsh-browser-annotator/bridge/events` (GET SSE) and `/dsh-browser-annotator/bridge/reply` (POST JSON). Routes use DSH's default route authentication and request-trust fence and are never registered with authentication disabled.
- **Same-origin only.** There is no CORS. Both routes check the `Origin` header when present against the Host origin or the Desktop application origin (`dsh-app://app`); DSH Desktop forwards relative app requests to the Host under the authenticated session and strips `Origin`. No `Referer` check is used. Bridge bodies are capped at 1 MiB and pending commands at 8.
- **No external network.** Plugin code does not call external services, remote assets, telemetry, update checks, or remote fonts. The Web Client bridge uses `fetch` and `EventSource` only for the two relative bridge routes; the Host does not fetch outbound. Page network activity happens inside DSH's browser guest, and screenshots use DSH's existing image upload only on user-chosen **Send now**.
- **No arbitrary page scripting tool.** Agent tools use snapshot refs and page-agent commands; there is no CSS selector, JavaScript evaluation, cookie, storage, header, credential, or form-value tool.
- **Bounded page exposure.** Snapshot elements are limited to visible semantic/interactive candidates and open shadow roots; hidden, `aria-hidden`, `inert`, CSS-hidden, zero-area, overlay-host, password, file, and hidden input elements are excluded. Names, text, titles, URLs, and excerpts are redacted and bounded. Password and file inputs are never exposed to a ref.
- **Untrusted page content.** Tool results mark page-derived content as untrusted evidence. User comments are JSON-quoted as user text. Rendered tool text is bounded by the snapshot and annotation limits.
- **Model-facing URLs are redacted in snapshot and annotation context.** Scheme, host, port, and path are kept; query values become `redacted`; hash-route fragments are kept with the same query rule; other fragments are omitted. `browser_navigate` is the exception: its result includes the observed page URL after navigation so the agent can see where it landed.
- **Local selection state.** Pending annotations live in memory; address/title checkpoints live in `localStorage` under `dsh-browser-annotator.checkpoint.v1:<sessionId>:<tabId>`. Cookies, page storage, form values, and native history are not copied.
- **Opt-in screenshot.** A screenshot is captured only when the user checks **Include screenshot** and chooses **Send now**, and is uploaded through DSH's existing attachment upload for that session. Agent tools cannot capture screenshots.
- **Browser tools act on what you see.** Commands reveal and focus the target Browser tab before acting; they do not silently mutate a background session. Interactive picks require the tab to remain visible and resolve `browser-hidden` if it is hidden while waiting.

## Limits

- Selection batch: at most 12 pending items.
- Comments, visible text chunks, and DOM excerpts: up to 2,000 characters each.
- Region text: up to 1,200 characters.
- Computed styles: at most 16 allowlisted properties per element.
- Locator candidates: at most 6 per element.
- Total selection context: 48,000 characters. The formatter drops computed styles, then DOM excerpts, then extra locators, then reduces page text to a marked 400-character cap; if still too large, add/send is refused.
- `browser_snapshot`: up to 80 elements, 4,000 text characters, and 160-character element labels. Defaults: 40 elements, 1,500 text characters, text included.
- `browser_type`: up to 4,000 characters. `browser_scroll`: 1–5,000 pixels per call (default 600).
- Interactive pick: waits up to 120 seconds locally; the Host tool timeout is 130 seconds.
- Bridge: 1 MiB reply bodies, 8 pending commands, bounded command/result validation. Agent command results are capped at 1 MiB.

## Limitations

- HTTP and HTTPS pages only. Bare hosts are normalized to `https://`; credentials, non-HTTP schemes, and the DSH application origin are rejected.
- Iframe contents are not entered; an iframe element itself can be selected. Closed shadow roots are not entered; open shadow roots are supported.
- Agent element targets are snapshot refs only; region targets are viewport rectangles. There is no arbitrary selector, point click, or JavaScript evaluation tool.
- `browser_navigate` reports the observed page URL after navigation; other tool page context and annotation context redact URL query values and non-route fragments.
- Typing supports text-like inputs, textareas, and contenteditable elements. Password, file, hidden, checkbox, radio, and other non-text controls are rejected.
- Agent annotation tools add to the pending batch but cannot add a prompt quote or send a message.
- The optional screenshot is a viewport of the current page only; selections from other pages are text-only in the context.
- Saved-address restore is URL and title only, and only after the user chooses **Restore**; page memory, forms, and native history are not restored.
- The built-in Browser remains authoritative for layout, shortcut, guide, and tab type. While the plugin is enabled, built-in Browser body/title UI changes do not automatically appear.
- Version 0.2 uses generic DSH tool cards and no custom tool-view slot. Tools must be read and called through their names, descriptions, and rendered text.
- The plugin depends on an undocumented DSH Desktop capability, the guest-lease browser bridge used by the built-in Browser. It gates on protocol version `1` and is verified against DSH Desktop 0.3.0-rc.2; see the changelog for release verification.
- A v0.1 **Annotator** tab is not converted into a Browser tab and its pending batch is not migrated. The migration notice only opens the Browser and closes the old tab.
- Version 0.2 still relies on real-webview validation for `executeJavaScript`, `sendInputEvent`, and `insertText` in the DSH Desktop guest; see the CHANGELOG verification record for what was exercised on which OS.

## Development

Requirements: Node.js 24.15 or later and npm.

```sh
npm ci
npx playwright install chromium
npm run check
```

On Linux, install Playwright's browser dependencies once if needed:

```sh
npx playwright install-deps chromium
```

Useful commands:

| Command | Purpose |
| --- | --- |
| `npm run build` | Build the Host half, client bundle, and page-agent bundle. |
| `npm run typecheck` | Run TypeScript with strict checking. |
| `npm run check:guards` | Scan runtime code, the package manifest, and the public tree. |
| `npm test` | Build, run unit and React component tests, then run browser tests. |
| `npm run check:build` | Fail when committed `lib/` or `dist/` artifacts differ from a fresh build. |
| `npm run check` | Typecheck, guards, build, unit/component tests, browser tests, and a build-drift check. |

The build produces `lib/index.js` (Host tools and bridge routes), `lib/client.js` (Browser takeover, annotation UI, page owner, and bridge transport), and `dist/page-agent.js` (in-page agent v2). Artifacts are committed so installation from GitHub needs no build step or install script.

Architecture:

- **Host:** `src/index.ts` registers eight tools and the bridge routes; `src/host/bridge.ts` correlates commands, enforces pending limits, and handles timeout/cancel; `src/host/routes.ts` serves authenticated SSE and reply routes; `src/host/tools.ts` defines raw DSH `ToolDefinition` objects and bounded renderers.
- **Client:** `src/client/index.tsx` shadows the built-in Browser body/title slots at priority `-1`, registers the legacy notice, and connects the client bridge. `BrowserAnnotatorBody.tsx` owns the webview, page-agent readiness, manual annotations, agent command execution, and interactive picks. `browser-commands.ts` implements the command semantics; `bridge.ts` routes commands to the active Browser tab; `native-input.ts` maps click/key input.
- **Page agent:** `src/page-agent/pick.ts` and `tools.ts` implement manual picking, snapshot refs, annotations, and fallback actions; `snapshot.ts` builds bounded metadata. The event envelope stays v1; the agent API handshake is version 2.
- **Shared:** `src/shared/tools.ts` and `src/shared/bridge.ts` hold strict schemas, command/result parsers, and bridge envelopes used on both sides.

The v0.2 design is in [docs/superpowers/specs/2026-12-16-internal-browser-annotator-design.md](docs/superpowers/specs/2026-12-16-internal-browser-annotator-design.md), its implementation plan is in [docs/superpowers/plans/2026-12-16-internal-browser-annotator.md](docs/superpowers/plans/2026-12-16-internal-browser-annotator.md), and the historical v0.1 design and plan remain in `docs/superpowers/` for reference.

## Testing and CI

- **Unit tests** cover URL and address policy, checkpoint and title stores, page-event and tool-result validation, bridge messages, Host bridge behavior, Host tool mappings and renderers, native input mapping, context formatting/reduction, selection batching, delivery, lease lifecycle, package metadata, and repository guards.
- **React component tests** drive `BrowserAnnotatorBody`, `BrowserTitle`, `LegacyAnnotatorNotice`, the bridge router/connection, and the command handler with a fake DSH runtime, guest bridge, and webview. They cover Browser takeover registration, injection failure and retry, stale probes, restore, hidden tabs, manual picking, marks, comments, quote/send, screenshot paths, popups, tool command routing, interactive pick success/cancel/hidden, and native click fallback.
- **Playwright tests** drive the page agent in Chromium for picking, overlay behavior, click suppression, strict CSP, shadow roots, frame shielding, hidden-content exclusion, secret redaction, form-data exclusion, locator candidates, region text, marks, snapshot refs, annotate actions, native-input prep/fallbacks, typing, key fallback, and scrolling.
- **CI** runs `npm run check` on Windows, Ubuntu, and macOS, including a build-drift check against committed `lib/` and `dist/` artifacts. The v0.2.0 verification record is in [CHANGELOG.md](CHANGELOG.md).

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) for development rules and the DCO requirement, and [SECURITY.md](SECURITY.md) for report handling. Do not include page content, cookies, credentials, or tokens in a report.

## License

MIT. See [LICENSE](LICENSE).
