# Browser Annotator for DeepSeek Harness Desktop

Browser Annotator is a local-only plugin for DeepSeek Harness (DSH) Desktop. It adds a floating visual-feedback overlay to DSH's built-in **Browser** tab: point at elements or regions, draw or type on the page, and tell the agent what to change. The same Browser and annotation capabilities are exposed to the agent through eight Claude-Code-style tools. Manual pointer selections and agent annotations share one pending batch, one selection schema, and one context formatter.

Browser Annotator is a community plugin. It is not an official DeepSeek product.

![Browser Annotator design preview](docs/assets/design-preview.png)

## What it does

- Replaces the built-in Browser body and title through DSH slots while keeping the Browser guide entry, `browser` tab kind, `browser.new` shortcut, layout, and `keepMounted` behavior. Disable the plugin and the built-in Browser is back.
- Adds a floating feedback overlay inside the Browser page: a circular pointer toggle beside **Go** in the URL bar row, a bottom toolbar with pointer, pen, rectangle, text, interact, screenshot, recording, trash, **Send**, and close controls, and a small comment box attached to every selected box.
- Pointer mode selects an element on click or a region on drag; pen draws freehand strokes; rectangle draws a box; text places a short label. Each selection gets its own inline comment box: type a comment, press Enter (or the check control) to save it, then use the pencil button beside the saved comment to edit it again. **Send** stages the feedback (a Page selection quote with the per-selection comments plus an annotated screenshot when applicable and any recording) in the chat composer; the message is sent only when you press Send in the chat box.
- A camera button captures the current page viewport without annotations. A video button records the page viewport for up to 30 seconds as WebM and shows a recording timer and Stop control. Either attachment can be staged with the feedback, and both can be staged together. Starting a recording selects **Interact with page** so clicks, typing, scrolling, and link navigation reach the page; choosing pointer, pen, rectangle, or text re-arms annotation without stopping the clip, and **Interact with page** resumes page actions on demand. A recording keeps running across page navigation.
- Recordings are previewable in place: click a `browser-recording.webm` file card in the DSH chat to open an in-window video preview with play/pause, seeking, fullscreen, and a resolved duration. Escape, a backdrop click, or the close button dismisses the preview. Previews work for earlier recordings in history as well as newly sent ones.
- Keeps the existing structured selection batch for agent tools: pins from agent annotations and pointer selections appear on the page, and `browser_annotations` still lists, removes, or clears them.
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

To pin this version (once its release tag is published):

```sh
dsh plugin --profile desktop add github:athnect/dsh-browser-annotator#v0.3.0
```

If your DSH build installs plugins through its plugin manager, add the same target to the desktop profile. Restart or reload DSH Desktop if the Browser changes do not appear immediately.

The public repository is [github.com/athnect/dsh-browser-annotator](https://github.com/athnect/dsh-browser-annotator).

After installing, open or reload a session and open the built-in **Browser** tab. Old 0.1 **Annotator** tabs show an "Open Browser" notice.

## Manual workflow

1. Open the built-in **Browser** tab, enter an `http://` or `https://` address, or a bare host such as `example.com`, and press **Go**.
2. Click the circular pointer button beside **Go** in the URL bar row to open the feedback overlay. Pointer mode is active first: click an element or drag a region. Choose the pen, rectangle, or text tool from the bottom toolbar to draw on the page, or **Interact with page** to click, type, and scroll without annotating. Use the camera button to capture a screenshot without annotations, or the video button to record the page viewport (up to 30 seconds, 4 fps).
3. After selecting an element or region, type the change request in the small comment box that opens beside its box. The selection highlight stays visible while you type. `Enter` or the checkmark saves the comment; `Shift+Enter` inserts a new line. The saved comment shows beside the box with an edit (pencil) button; clicking it reopens the same text box, prefilled, and Escape cancels the edit.
4. **Send** does not send directly: it stages the feedback in the chat composer as a `Page selection` quote (the full context travels when sent) plus screenshot and/or recording draft attachments, then clears the selections and closes the overlay. Review the draft in the chat box and press Send there to deliver it. One viewport screenshot is captured whenever a pointer selection or drawn mark exists, and an explicitly captured screenshot or recording is attached even with no annotations. Pressing **Send** while recording stops the clip and includes it. Agent tools never capture or send media.
5. Stop a recording with its red toolbar button or the **Stop** control in the recording pill; the clip is staged for **Send** (a 30-second cap stops it automatically). **Trash** clears drawn marks, pending selections and comments, the staged screenshot, and the recording. **Close** (or the arrow toggle beside **Go**) exits feedback mode, cancels an in-progress recording, and clears the pending selections (their boxes and comments leave the page); drawn marks and staged attachments keep their existing behavior. Press `Escape` in the toolbar or page to exit too.
6. Use **Open externally** in the navigation row to open the current page in the system browser, like the built-in Browser control.

While a recording is active, **Interact with page** is selected automatically so page clicks, typing, scrolling, and link navigation flow through. Choose any annotation tool to annotate on demand, then **Interact with page** again to resume page actions; switching tools or navigating does not stop the clip. The recording stays active across page loads and captures the new page once it renders.

After the staged feedback is sent from the chat box, click the recording attachment card in the chat message to open its video preview. The preview plays through a local Blob URL loaded from the authenticated same-origin recording route; it does not leave DSH or open an external player.

When the page agent cannot start, the Browser reports a specific reason (`executeJavaScript-unavailable`, `executeJavaScript-timeout`, `page-error`, or `handshake-failed`) with a **Retry** action.

The tab keeps its page, guest lease, marks, and pending batch while hidden or while the sidebar is collapsed. A hidden tab closes the overlay, disarms tools, and cancels an in-progress recording. Full navigation while not recording closes the overlay and clears staged screenshots and recordings; while recording it keeps the overlay and clip alive, clears page-scoped marks and any staged screenshot, and re-arms the selected annotation tool on the new page. Closing the tab releases the lease, removes its bridge registration, and discards pending state.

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

Interactive annotation: call `browser_annotate` without a `target`. The tool opens the feedback overlay, waits for you to pick in the Browser tab (up to 120 seconds), adds the pick to the same pending batch as manual selections, and returns it. Press `Escape`, choose the close control, or cancel the tool call to end the wait. Annotation text you type in the prompt bubble is visible to the agent only after you send it or the agent lists annotations.

Agent annotations join the same pending batch as manual pointer picks. Tools never send messages, capture screenshots or recordings, press **Send**, or clear drawn marks or staged media; those stay user-only.

The Web Client displays these tools with DSH's generic tool card. Version 0.3 adds no custom `tool.call.toolview` cards.

### Approval policy

Browser Annotator adds no plugin-level approval prompt. Mutating tools (`click`, `type`, `press_key`, `scroll`, `annotate`, and clearing annotations) are ordinary DSH tools under whatever approval policy the profile composes. A permissive policy such as approval `never` runs them without per-call prompts; configure DSH's approval policy if you want prompts or denials. Tools do not bypass DSH authorization or the guest sandbox.

## Privacy and trust boundary

- **One local bridge and media route.** The plugin registers a same-origin bridge on DSH's existing Host web server at `/dsh-browser-annotator/bridge/events` (GET SSE) and `/dsh-browser-annotator/bridge/reply` (POST JSON), plus a same-origin recording preview route at `/dsh-browser-annotator/recording` (GET, video/webm). Routes use DSH's default route authentication and request-trust fence and are never registered with authentication disabled.
- **Same-origin only.** There is no CORS. All routes check the `Origin` header when present against the Host origin or the Desktop application origin (`dsh-app://app`); DSH Desktop forwards relative app requests to the Host under the authenticated session and strips `Origin`. No `Referer` check is used. Bridge bodies are capped at 1 MiB and pending commands at 8.
- **No external network.** Plugin code does not call external services, remote assets, telemetry, update checks, or remote fonts. The Web Client bridge uses `fetch` and `EventSource` only for the two relative bridge routes, and the recording preview uses `fetch` only for the relative recording route; the Host does not fetch outbound. Page network activity happens inside DSH's browser guest. Screenshots and recordings become chat-composer draft attachments only on user-chosen **Send**; DSH's composer owns that draft upload (it may start uploading right away). The message still goes only when the user sends the draft from the chat box.
- **No arbitrary page scripting tool.** Agent tools use snapshot refs and page-agent commands; there is no CSS selector, JavaScript evaluation, cookie, storage, header, credential, or form-value tool.
- **Bounded page exposure.** Snapshot elements are limited to visible semantic/interactive candidates and open shadow roots; hidden, `aria-hidden`, `inert`, CSS-hidden, zero-area, overlay-host, password, file, and hidden input elements are excluded. Names, text, titles, URLs, and excerpts are redacted and bounded. Password and file inputs are never exposed to a ref.
- **Untrusted page content.** Tool results mark page-derived content as untrusted evidence. User comments are explicit user text; page-derived values stay labeled as untrusted. Rendered tool text is bounded by the snapshot and annotation limits.
- **Model-facing URLs are redacted in snapshot and annotation context.** Scheme, host, port, and path are kept; query values become `redacted`; hash-route fragments are kept with the same query rule; other fragments are omitted. `browser_navigate` is the exception: its result includes the observed page URL after navigation so the agent can see where it landed.
- **Local selection state.** Pending annotations, the staged screenshot, and the recording Blob live in memory; address/title checkpoints live in `localStorage` under `dsh-browser-annotator.checkpoint.v1:<sessionId>:<tabId>`. Cookies, page storage, form values, and native history are not copied.
- **User-only screenshot.** A screenshot is captured when the user presses the camera button, or automatically on **Send** when the page has a pointer selection or drawn mark. **Send** stages it as a chat-composer draft attachment (the composer owns its upload); the message is sent only by the user's Send in the chat box. Feedback without a staged screenshot is text-only. Agent tools cannot capture screenshots or send messages.
- **User-only page recording.** The video button records only the Browser page viewport through repeated `capturePage()` frames, with no microphone audio and no desktop/window capture. The WebM Blob stays local until the user chooses **Send**, when it becomes a chat-composer draft attachment owned by the composer; the message is sent only by the user's Send in the chat box. Recordings are capped at 30 seconds, 4 fps, and a 1280px canvas width; closing the overlay, hiding the tab, a main-frame load failure, a guest crash, or an agent tool command cancels an in-progress recording. Navigation does not cancel it: the clip continues into the next page so a user flow can be demonstrated. Agent tools cannot start, stop, or delete a recording.
- **Recording preview route.** The preview route accepts only a `browser-recording*.webm` reference with a `sha256:<64 hex>` attachment id and a byte count up to 64 MiB, then streams bytes through DSH's attachment store, whose read verifies byte length and digest. It exposes no general file path or directory access and is never a general purpose attachment reader. The client loads the bytes as a Blob URL, displays a modal `<video>` with native controls, and revokes the URL when the preview closes.
- **Browser tools act on what you see.** Commands reveal and focus the target Browser tab before acting; they do not silently mutate a background session. Interactive picks require the tab to remain visible and resolve `browser-hidden` if it is hidden while waiting.

## Limits

- Selection batch: at most 12 pending items.
- Comments, visible text chunks, and DOM excerpts: up to 2,000 characters each.
- Region text: up to 1,200 characters.
- Computed styles: at most 16 allowlisted properties per element.
- Locator candidates: at most 6 per element.
- Total selection context: 48,000 characters. The formatter drops computed styles, then DOM excerpts, then extra locators, then reduces page text to a marked 400-character cap; if still too large, add/send is refused.
- Per-selection comment: up to 2,000 characters, shown in an inline comment box beside its selection box and as a saved comment chip with an edit (pencil) button. Visual annotations: at most 24 marks; a stroke holds up to 400 points; a text label holds up to 120 characters.
- Attachments: one screenshot (PNG) and one recording (WebM) can be staged at a time. A recording is at most 30 seconds, sampled at 4 fps, and never upscaled beyond 1280px wide. Replacing an attachment replaces the previous one.
- Recording preview: at most 64 MiB; only a single modal is open and playback runs in memory through a Blob URL. A `browser-recording.webm` recording without a cached duration is probed once to compute the full timeline.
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
- Agent annotation tools add to the pending batch but cannot send a message, capture a screenshot or recording, clear drawn marks, or remove media attachments.
- **Send** stages feedback in the chat composer: a viewport screenshot of the current page whenever a pointer selection or drawn mark exists, plus any staged screenshot or page-only WebM recording, plus the feedback quote. Selections from other pages stay text-only in the context. **Send** never sends the message itself; the user's Send in the chat box does.
- A recording captures the page viewport at 4 fps (up to 30 seconds); it has no audio and does not capture other DSH panels or applications. It includes the page's annotations at the time each frame is captured, but not annotations added after recording ends. The recording pill and red stop button are host chrome and are not recorded.
- Explicit screenshots are snapshots of the moment the camera button was pressed. When annotations are also present, **Send** captures a fresh annotated screenshot instead of using the staged one.
- Closing the overlay, hiding the tab, a main-frame load failure, a guest crash, or an agent tool command cancels an in-progress recording. Navigation during recording keeps the recording and overlay alive, clears page-scoped marks and a staged screenshot, and re-arms the selected annotation tool on the new page. A staged screenshot or stopped clip is cleared by **Trash**, a successful **Send**, navigation when no recording is active, or failure/crash events; it survives closing/reopening the overlay.
- Drawn strokes, rectangles, and text labels are visual annotations: they are carried in the attached screenshot, not in the structured agent context. They are lost on full navigation, reload, or after a successful **Send**.
- The pointer, pen, rectangle, text, and **Interact with page** tools operate on the visible page overlay. **Interact with page** disarms annotation so page actions pass through; the other tools capture page input for annotation. There is no undo history beyond **Trash**. Per-selection inline comment boxes live in the page overlay; agent tools can also set comments on their own batch items.
- The feedback overlay closes on full navigation, when the tab is hidden, or when an agent tool command runs. Explicit close (toggle, **Close**, Escape) clears the pending selections and their boxes and comments; automatic close paths (tab hidden, agent tool command) keep the pending batch. While recording, navigation keeps the overlay and recording open instead; marks and staged media follow the rules above.
- In-chat recording preview is limited to WebM files named `browser-recording.webm` or `browser-recording-<suffix>.webm` that were attached by this plugin. Other file cards remain unchanged. Preview relies on DSH's current React user-content structure to recover the exact attachment reference behind the clicked card; the file route still validates the reference and attachment-store integrity.
- Saved-address restore is URL and title only, and only after the user chooses **Restore**; page memory, forms, and native history are not restored.
- The built-in Browser remains authoritative for layout, shortcut, guide, and tab type. While the plugin is enabled, built-in Browser body/title UI changes do not automatically appear.
- Version 0.3 uses generic DSH tool cards and no custom tool-view slot. Tools must be read and called through their names, descriptions, and rendered text.
- The plugin depends on an undocumented DSH Desktop capability, the guest-lease browser bridge used by the built-in Browser. It gates on protocol version `1` and is verified against DSH Desktop 0.3.0-rc.2; see the changelog for release verification.
- A v0.1 **Annotator** tab is not converted into a Browser tab and its pending batch is not migrated. The migration notice only opens the Browser and closes the old tab.
- Version 0.3 uses real-webview features (`executeJavaScript`, `sendInputEvent`, `insertText`, and `capturePage` media capture) validated in the DSH Desktop guest; see the CHANGELOG verification record for what was exercised on which OS.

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

The build produces `lib/index.js` (Host tools and bridge routes), `lib/client.js` (Browser takeover, floating feedback UI, page owner, and bridge transport), and `dist/page-agent.js` (in-page agent v3). Artifacts are committed so installation from GitHub needs no build step or install script.

Architecture:

- **Host:** `src/index.ts` registers eight tools and the bridge routes; `src/host/bridge.ts` correlates commands, enforces pending limits, and handles timeout/cancel; `src/host/routes.ts` serves authenticated SSE and reply routes; `src/host/tools.ts` defines raw DSH `ToolDefinition` objects and bounded renderers.
- **Client:** `src/client/index.tsx` shadows the built-in Browser body/title slots at priority `-1`, registers the legacy notice, connects the client bridge, and mounts the frame-wide recording preview layer. `BrowserAnnotatorBody.tsx` owns the webview, page-agent readiness, feedback overlay state, media staging, composer-draft staging flow, agent command execution, and interactive picks; `BrowserBar.tsx` hosts the URL-row arrow toggle beside **Go**, `FeedbackOverlay.tsx` renders the recording indicator, status, and bottom toolbar (inline comment boxes live in the page-agent overlay), and `screen-recorder.ts` captures viewport frames into a bounded WebM clip. `recording-preview.tsx` handles chat-card clicks, Blob loading, the video modal, and its duration probe; its fetch helper lives in `bridge.ts`. `browser-commands.ts` implements the command semantics; `bridge.ts` routes commands to the active Browser tab; `native-input.ts` maps click/key input; `delivery.ts` stages the feedback context as a composer quote plus screenshot and recording draft attachments.
- **Host media route:** `src/host/recording-route.ts` registers `/dsh-browser-annotator/recording`, validates the narrow recording reference, and streams verified bytes from DSH's attachment store. `src/index.ts` wires it alongside the two bridge routes when the attachment service is available.
- **Page agent:** `src/page-agent/pick.ts`, `tools.ts`, and `overlay.ts` implement pointer mode (click element or drag region), pen/rectangle/text marks, snapshot refs, annotations, and fallback actions; `snapshot.ts` builds bounded metadata. The event envelope stays v1; the agent API handshake is version 3.
- **Shared:** `src/shared/tools.ts` and `src/shared/bridge.ts` hold strict schemas, command/result parsers, and bridge envelopes used on both sides; `src/shared/format.ts` owns the feedback context, including screenshot and recording metadata.

The v0.2 design is in [docs/superpowers/specs/2026-12-16-internal-browser-annotator-design.md](docs/superpowers/specs/2026-12-16-internal-browser-annotator-design.md), its implementation plan is in [docs/superpowers/plans/2026-12-16-internal-browser-annotator.md](docs/superpowers/plans/2026-12-16-internal-browser-annotator.md), and the historical v0.1 design and plan remain in `docs/superpowers/` for reference. The v0.3 floating feedback overlay is described in [docs/superpowers/specs/2026-12-17-floating-feedback-overlay-design.md](docs/superpowers/specs/2026-12-17-floating-feedback-overlay-design.md).

## Testing and CI

- **Unit tests** cover URL and address policy, checkpoint and title stores, page-event (including comment events) and tool-result validation, bridge messages, Host bridge behavior, Host tool mappings and renderers, the recording preview route and its reference validation, native input mapping, context formatting/reduction (including recording metadata), selection batching, composer staging (context, screenshot/recording draft attachments, rollback), lease lifecycle, package metadata, and repository guards.
- **React component tests** drive `BrowserAnnotatorBody`, `FeedbackOverlay`, `RecordingPreviewLayer`, `BrowserTitle`, `LegacyAnnotatorNotice`, the bridge router/connection, and the command handler with a fake DSH runtime, guest bridge, and webview. They cover Browser takeover registration, injection failure and retry, stale probes, restore, hidden tabs, overlay open/close and tool switching, per-selection comment events, clearing selections on close, composer-draft staging and rollback, visual marks, explicit screenshots, screen recording start/stop/send/cancel/retry, interacting and annotating during a recording, recording across navigation, recording preview loading/playback/close/error paths, screenshot paths, popups, tool command routing, interactive pick success/cancel/hidden, and native click fallback.
- **Playwright tests** drive the page agent in Chromium for picking, pointer drag regions, overlay behavior, click suppression, native page clicks after annotation is disarmed, strict CSP, shadow roots, frame shielding, hidden-content exclusion, secret redaction, form-data exclusion, locator candidates, region text, marks, inline per-selection comment editors and events, pen/rectangle/text visual annotations and limits, snapshot refs, annotate actions, native-input prep/fallbacks, typing, key fallback, and scrolling.
- **CI** runs `npm run check` on Windows, Ubuntu, and macOS, including a build-drift check against committed `lib/` and `dist/` artifacts. The v0.3.0 verification record is in [CHANGELOG.md](CHANGELOG.md).

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) for development rules and the DCO requirement, and [SECURITY.md](SECURITY.md) for report handling. Do not include page content, cookies, credentials, or tokens in a report.

## Donate Us, If we made your day!

Browser Annotator is a community plugin maintained voluntarily. If it made your day, please consider [donating through GitHub Sponsors](https://github.com/sponsors/athnect). Donations are optional and help fund maintenance, testing, and new browser feedback features.

You can also support the project by reporting bugs, sharing it with other DSH users, or contributing code. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE).
