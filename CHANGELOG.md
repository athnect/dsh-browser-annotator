# Changelog

All notable changes to Browser Annotator are recorded here. The project follows semantic versioning.

## [0.4.0] - 2026-12-18

### Added

- Per-selection inline comment boxes in the page overlay: selecting an element or region opens a small comment editor beside its box, the highlight stays visible while typing, Enter/✓ saves, and the saved comment shows an edit (pencil) button that reopens the same box prefilled. Comments are stored on `PendingSelection.comment` (up to 2,000 characters) and stay the `User comment:` line in the feedback context.
- Page-event envelope v1 adds `{ v: 1, type: "comment", order, comment }`; the page agent API adds `commitCommentEdit()` so an open edit can be committed before Send builds its payload, and `setFeedbackOpen(boolean)` so Escape still closes the overlay while the page tool is disarmed (Interact mode). API version stays 3. Pending comment events survive a re-arm, and comments drain while the overlay is open even without an armed page tool.

### Fixed

- Closing the feedback overlay with the arrow toggle, **Close**, or Escape now clears the pending selections, their comments and their boxes from the page. Reopening starts with no leftover selection boxes. Drawn marks and staged media keep their existing close behavior.

### Changed

- The global **Tell the agent what to change** prompt bubble is removed; per-selection comments are the user-authored text sent with feedback.
- **Send** no longer calls the session prompt directly. It stages the feedback in the chat composer as a `Page selection` quote (`inputActions.insertQuote`) plus real screenshot/recording draft attachments (`conversation.createDrafts` + `inputActions.addAttachments`), clears the annotations, and closes the overlay. The user's own Send in the chat box delivers the message. A refused quote/attachment rolls the staged pieces back and keeps the batch for retry.
- Composer staging replaced the old direct-upload prompt path; new failure messages cover composer/attachment/quote refusal.

### Verification

- **Automated (Windows, Node 24.22.3):** `npm run check` passes — typecheck, repository guards, 224 Vitest tests across 27 files, 47 Playwright Chromium tests, and the build-drift check against committed `lib/` and `dist/` artifacts.
- **Live DSH Desktop 0.3.0-rc.4 Browser smoke (ATHNECT website v11 mock):** selected two elements, saved a comment beside each box, re-opened the first from its pencil and edited it, then pressed Send. The overlay closed, annotations cleared, and the chat composer held an unsent `Page selection 2 items` quote with a screenshot attachment; no message was sent. Reopening the overlay showed no stale boxes, and Close cleared a fresh selection. The live pass also caught and fixed a saved-comment chip that wrapped one letter per line.

## [0.3.0] - 2026-12-18

### Added

- Floating feedback overlay inside the built-in Browser page: a circular pointer toggle beside **Go** in the URL bar row, a **Tell the agent what to change** prompt bubble with save/checkmark, and a bottom pill toolbar with pointer, pen, rectangle, text, interact, screenshot, recording, trash, **Send**, and close.
- Pointer mode selects an element on click or a region on drag; pen draws freehand strokes; rectangle draws a box; text places a bounded label. Drawn marks render in the existing closed-shadow page overlay and are included in the viewport screenshot.
- **Send** shares the user instruction, one annotated viewport screenshot when there are pointer selections or drawn marks, and structured selection context in a single session message. Prompt-only sends are plain text with no capture or upload. Successful sends clear the instruction, marks, and pending batch; failures keep them.
- Page agent API version 3: `arm` accepts pen/rectangle/text tools; `clearVisual()` and `visualCount()` manage drawn marks; `PageEvent` adds a bounded `{ type: "visual", count }` event. New limits: 24 visual marks, 400 points per stroke, 120 characters per text label, 2,000 characters per prompt.
- Feedback context formatting (`Browser feedback context (v1).`) with user instruction, redacted page context, visual mark count, and structured selection blocks.
- **Screenshot option:** a camera button captures the current page viewport as PNG without annotations, stages it, and attaches it on **Send**. A staged screenshot is cleared by **Trash**, a successful send, navigation, or failure events; annotations added later cause **Send** to capture a fresh annotated screenshot.
- **Recording option:** a video button records only the Browser page viewport by capturing frames at 4 fps into a WebM (VP9/VP8, up to 30 seconds, up to 1280px wide, no audio). A red recording pill shows elapsed time and **Stop**; the toolbar button becomes a red stop control. A captured clip is staged and attached as a generic session file on **Send**, appearing after any screenshot file and before the text context. Closing the overlay, hiding the tab, a main-frame load failure, a crash, or an agent command cancels an active recording; **Send** stops and includes it.
- **Interact with page mode:** a circular-target cursor tool disarms the page agent so real page clicks, typing, scrolling, and navigation pass through while keeping marks, pins, prompt, and overlay visible. Starting a recording selects Interact automatically. Choosing pointer, pen, rectangle, or text re-arms that annotation tool without stopping the clip; choosing Interact resumes page actions. Switching tools repeatedly does not affect the recording.
- **In-chat recording preview:** clicking a `browser-recording.webm` file card in the DSH chat opens an in-window modal video player with native controls and a resolved timeline, including for recordings already in session history. The file card gains a pointer cursor and hover highlight. A document-level click handler recovers the exact attachment reference from the message's owning React user-content props, so same-named recordings stay unambiguous; it then loads bytes through the new GET `/dsh-browser-annotator/recording` same-origin route and plays a Blob URL. Escape, backdrop click, or the close button dismisses the player and revokes its URL. MediaRecorder's missing WebM duration is probed once on metadata load so seek and time display work.
- **No lost selection on immediate Send:** page-agent drain polling now shares one serialized queue. **Send**, the camera button, and switching to **Interact with page** drain pending page events before taking their snapshot/capture, so an element or region clicked just before the button press is included in the structured selection batch and its pin appears in the screenshot instead of being discarded when the picker disarms.
- **Recording across navigation:** while a recording is active, full and in-page navigation keep the overlay, recording timer, prompt, and clip alive. Full navigation clears page-scoped visual marks and a staged screenshot, keeps the structured batch, captures the new page once it renders, and re-arms the selected annotation tool after the new page agent injects (Interact stays disarmed). Without an active recording, navigation retains the previous close/clear behavior.
- Screenshot and recording metadata are added to the feedback context (`Screenshot:` / `Recording: … (0:04, video/webm, 1.6 MB).`). Upload failures keep the staged media for retry; a recording upload failure reports `recording-upload-failed`.
- Unit, component, and Playwright coverage for the overlay controls, prompt save/send, visual marks and caps, text editing/cancel, pointer drag regions, explicit screenshot flows, recording start/stop/send/cancel/retry, Interact/annotation switching during recording, recording across navigation, feedback formatting/delivery, and legacy tool flows.
- **Optional sponsorship:** the README's "Donate Us, If we made your day!" section asks for optional donations through GitHub Sponsors, and `.github/FUNDING.yml` enables the repository's Sponsor button. `package.json` declares the same funding URL.

### Changed

- The manual annotation row, collapsible selection panel, per-selection comments UI, **Add to prompt**, **Send now**, and **Include screenshot** checkbox are replaced by the overlay. Agent tools still share the pending selection batch and render pins for it.
- Screenshots are included whenever **Send** carries a pointer selection or drawn mark, or when the camera button staged one; prompt-only feedback skips the screenshot. No screenshot is ever captured by an agent tool.
- Pointer mode stays armed for repeated selections; `Escape` cancels an in-progress drag or text edit first, then exits feedback mode. Closing the overlay keeps marks, prompt, and staged media until **Trash** or **Send**; an active recording is cancelled instead of continuing invisibly.
- Agent tool commands close the overlay before executing; interactive `browser_annotate` opens it in pointer mode with tools locked, then closes it on completion, cancellation, timeout, hide, or crash.
- When no recording is active, full navigation closes the overlay, resets drawn marks and staged media, and keeps the structured batch; in-page navigation keeps the page agent ready while closing the overlay and clearing staged media. With a recording active, navigation instead keeps the overlay and clip alive per the recording rules above.
- The prompt bubble is host chrome and never appears in screenshots; drawn marks, selection pins, and the text-editor field live in the page overlay.
- The arrow toggle now sits in the Browser URL bar immediately after **Go** instead of floating over the top-right of the page; the prompt bubble uses the freed page width (up to 480px).
- The prompt is an auto-growing textarea: it wraps and grows taller as the instruction gets longer, up to 160px before scrolling internally. `Shift+Enter` inserts a newline; `Enter` still saves.

### Removed

- `SelectionPanel` and `SelectionToolbar` components, the top annotation row, selection count toggle, comment textareas, screenshot checkbox, Add to prompt, and Send now controls, along with their unused copy and CSS.

### Security

- Drawn marks, the prompt, screenshots, and recordings are user-only inputs. Agent tools cannot capture screenshots or recordings, send messages, clear drawn marks or media, or set the prompt; interactive annotate only adds one structured selection to the batch.
- The prompt is explicit user-authored text capped at 2,000 characters; page-derived selection context remains redacted, bounded, and labeled as untrusted. Visual marks stay in the browser guest and are exposed only through the user-chosen screenshot.
- New page-agent surfaces are bounded: 24 marks, 400 stroke points, 120-character text labels, three retry attempts on the version-3 handshake, and strict page-event validation for visual counts. No new network surface or page-scripting capability is added.
- **Send** requires a prompt, selection, drawn mark, explicit screenshot, or recording; a visual mark count without an attached screenshot is refused before upload or prompting. Capture/upload failure keeps annotations and staged media for retry.
- Recordings are page-viewport only: no microphone, desktop, other-window, or host-chrome capture. Frame production is bounded to 4 fps, a 30-second timer, a 1280px canvas width, and a 1.5 Mbps target bitrate. The recording Blob remains local until **Send**, then uploads through DSH's authenticated generic session file upload. No external network surface is added.
- The in-chat recording preview adds one authenticated same-origin GET route, `/dsh-browser-annotator/recording`. It accepts only a tightly validated `browser-recording*.webm` reference (`sha256:<64 hex>` attachment id, byte count at most 64 MiB), streams bytes through DSH's attachment store with digest/length verification, sets `nosniff`, and exposes no path, directory, or arbitrary attachment reader. The client resolves the exact attachment reference from the displayed message's React user-content props, fetches into a Blob URL, and revokes that URL on close. Other file cards are untouched.

### Verification

- **Automated (macOS 27.2.1, Node 24.15.0):** `npm run check` passes on `feat/floating-feedback-overlay`: typecheck, repository guards, 219 Vitest unit/component tests across 27 files, 37 Playwright Chromium page-agent tests, and the build-drift check against committed `lib/` and `dist/` artifacts.
- **Real DSH Web client with Desktop bridge test double (macOS 27.2.1):** the local build loaded in DSH 0.3.0-rc.2, won the Browser body/title slots, connected the bridge, and opened the new overlay. The DOM check confirmed the arrow toggle is inside the URL bar immediately after **Go** (and not inside the page); a 141-character instruction grew the prompt textarea from 36px to 69px and the bubble from 46px to 79px. The camera button staged a screenshot, the video button recorded real `capturePage()` frames through `MediaRecorder` (7 frames in 1.4s), the timer showed `Recording 0:01`, and Stop staged the clip with `Screen recording attached (0:01). Send when ready.`; no console errors. A follow-up smoke confirmed Record auto-selected **Interact with page** (webview disarmed), a simulated full navigation kept the overlay and recording alive and re-enabled the agent, selecting Draw armed the pen while recording continued, and choosing Interact again disarmed it.
- **Real DSH Desktop Electron guest (macOS 27.2.1):** a live feedback message delivered both attachments and their context through the installed browser UI. The attached screenshot was 1752x1323 with five element selections; the recording was a 292,660-byte WebM (VP9, 1280x966, 4 fps, 80 frames, 19 seconds) and the context line reported `Recording: screen recording of the current page attached (0:19, video/webm, 285.8 KB).` Extracted frames confirmed page content, hover labels, and selection overlays without host chrome. This validates real Electron screenshot capture, `capturePage()`→`MediaRecorder` recording, image and generic-file uploads, and combined feedback delivery.
- **Real DSH Desktop Interact-mode recording (macOS 27.2.1):** a 30-second recording-only feedback message (1,608,302 bytes; WebM VP9, 1280x966, 4 fps, 117 frames; context line `Recording: … (0:30, video/webm, 1.5 MB)`) captured typed page input, search results, a full navigation to a destination site, and further browsing in one clip. It arrived without an instruction, selection, or screenshot, and the context correctly reported the final page title and URL. Extracted frames confirmed the recording continued across the page load and showed only page content, with no host chrome. This validates auto-selected Interact mode, real page actions during recording, recording continuity across navigation, and the 30-second auto-stop in the Desktop Browser.
- **Recording preview smoke (DSH Web client, real Host route and real 30-second recording):** clicking the `browser-recording.webm` card opened the modal; `/dsh-browser-annotator/recording` returned HTTP 200 with 1,608,302 bytes and `video/webm`; the `<video>` reached `readyState=4` at 1280x966, resolved a finite 29.929s duration after the metadata probe, auto-played (`currentTime` advanced, `paused=false`), and closed cleanly with the Blob URL revoked and no console errors.
- **Pending:** Windows/Ubuntu manual smoke and real-Desktop edge cases (click-to-preview inside the Electron window, switching to an annotation tool and back mid-recording, upload-failure recovery). The existing Electron native-input, bridge, page-agent, and agent-tool suites remain green.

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

### Fixed

- Tab routing now keys Browser bodies by `(sessionId, tabId)` and marks a tab active when it becomes visible, so same-named tabs in different sessions cannot steal or lose commands.
- `browser_annotations` with `detail: "full"` now renders bounded, redacted selection detail (page context, rects, locators, text, styles, DOM excerpt, and region text) instead of repeating summaries, and snapshot/annotation renders include the bounded page and target fields promised by the design.
- Snapshot, annotation, click, type, press-key, and scroll output redacts URL query values and non-route fragments; `browser_navigate` intentionally reports the observed post-navigation URL. Explicit page roles are redacted and capped at the role length limit.
- Hidden, disconnected, zero-area, or unfocusable snapshot targets are rejected before click/type/annotation mutation; `prepare_type` verifies that the requested element owns focus before native typing can run.
- In-page navigation is no longer treated as a full navigation: it disarms picking through the page agent, keeps the current agent ready, and completes pending navigate tools, while hash/`history.pushState` changes update the address, title, checkpoint, and marks.
- The first real document clears the bootstrap `about:blank#lease` history entry so Back cannot land on the blank page.
- An interactive agent pick is cancelled by **Stop picking**, **Send now**, guest crashes, load failures, tab hide, and navigation; pick-mode controls are locked while the request is pending.
- Stale queued pick events are discarded when a new pick session starts, and a full pending batch rejects an interactive annotate request before waiting for a pick.
- `retryInjection` now clears the agent-failed ref used by tool-side readiness checks; oversized page-agent results and slow navigate waits are bounded; navigation rejects an invalid URL before opening a Browser tab.

### Security

- Added one local same-origin bridge on DSH's existing authenticated web server. Routes use DSH's default route authentication and request-trust fence, check `Origin` when present against the Host or `dsh-app://app`, send no CORS headers, cap reply bodies, and validate commands/replies/results strictly.
- No plugin approval prompt is added. Mutating browser tools are ordinary DSH tools under the composed approval policy; permissive profiles such as approval `never` run them without per-call prompts. This behavior is documented in the README and SECURITY.
- Agent tools use snapshot refs and viewport rectangles only: no CSS selector, JavaScript evaluation, cookie, storage, header, credential, download, file chooser, or form-value tool. Password, file, hidden, `aria-hidden`, `inert`, CSS-hidden, and zero-area elements are excluded from snapshots; page content is bounded and redacted.
- Browser tools reveal and focus the target Browser tab and require the target session to be mounted; interactive picks resolve `browser-hidden` when the tab is hidden while waiting.
- Repository guards allow `fetch` and `EventSource` only in `src/client/bridge.ts` and its generated `lib/client.js`; external URLs and all other runtime network APIs remain forbidden.

### Verification

- **Automated:** `npm run check` passed at release commit `944a979` (typecheck; repository guards across 99 text files; 176 Vitest unit/component tests in 24 files; 32 Playwright Chromium page-agent tests; build-drift check). CI run [49878315337](https://github.com/athnect/dsh-browser-annotator/actions/runs/49878315337) passed on macOS, Ubuntu, and Windows.
- **Install:** the annotated `v0.2.0` tag (commit `944a979`) was installed into DSH Desktop 0.3.0-rc.2 on macOS 27.2.1 through the plugin manager, replacing 0.1.0; the profile pins `github:athnect/dsh-browser-annotator#v0.2.0`, reports version 0.2.0, and exposed all eight tools. Apply was live (HMR), with no restart.
- **Slot takeover and bridge:** in a real DSH Web client using the same Host, with the Desktop bridge surface supplied as a test double, the installed client bundle loaded, opened an authenticated SSE connection, and won the keyed Browser body/title slots: the Browser tab showed the annotation row, selection panel, and plugin title, and commands round-tripped through SSE and the reply route.
- **Real Desktop Electron guest (macOS 27.2.1):** with the target session on-screen, all eight tools were exercised against a local HTTP fixture: navigate open, in-page hash, back, and reload; snapshot refs, bounds, redaction, and exclusions; native click; native `insertText` typing, Enter submit, and native `ArrowDown`; scroll by direction and ref; annotate by ref and region; annotation summary, full detail, remove, and clear; and errors for invalid URL, disabled/non-editable/stale refs, invalid scroll arguments, and an unmounted target session. Native paths were confirmed by result text and page state; target-session mounting was confirmed when commands timed out while another session was on-screen and succeeded after switching to this session.
- **Pending manual smoke:** manual pick/region drag, comments, Add to prompt, Send now with and without a screenshot, hide/close/restore, approved popups, and the legacy-tab notice were not exercised interactively in real DSH Desktop. They are covered by Vitest component tests and Playwright page-agent tests; a real Desktop manual pass and Windows/Ubuntu manual smoke remain pending. Known minor gaps: `browser_scroll`'s authoritative `scroll` field is current while its `page.scroll` field can lag the last snapshot, and `browser_snapshot` on a blank Browser tab returns `internal-error` instead of an empty-state error.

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
