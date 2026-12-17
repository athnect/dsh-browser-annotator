# Floating feedback overlay for the native Browser

Date: 2026-12-17
Status: implemented on `feat/floating-feedback-overlay`

## Summary

Version 0.3 replaces the v0.2 manual annotation row and selection panel with a floating feedback overlay inside the built-in Browser surface. The page stays the primary canvas: a circular pointer toggle beside **Go** in the URL bar opens a prompt bubble and a bottom toolbar for pointer selection, freehand drawing, rectangles, text labels, page interaction, screenshot capture, page recording, clearing, and sending. Agent tools continue to use the shared selection batch and the same Browser webview.

## Goals

- Match the reference visual-feedback workflow: a small circular annotation control beside the URL bar's **Go** button, a "Tell the agent what to change" prompt bubble, and a bottom pill toolbar with pointer, pen, rectangle, text, interact, screenshot, recording, trash, Send, and close.
- Keep the overlay chrome in the Browser host surface and render page marks in the existing closed-shadow page overlay, so marks survive close/reopen and appear in the viewport screenshot.
- Keep pointer selections structured: click selects an element, drag selects a region; these join the same pending batch that agent tools read and write.
- Let **Send** share a user instruction, an annotated screenshot, structured selection context, and an optional page recording in one user message. A prompt with no annotations or staged media is sent as plain text.
- Let the user capture a screenshot without annotations and record up to 30 seconds of the Browser page viewport, then attach either or both to the feedback message.
- Let recording and page interaction coexist: recording selects an **Interact with page** mode where real clicks, typing, scrolling, and navigation pass through, and any annotation tool can be chosen at any time without stopping the clip. Return to Interact to resume page actions. A recording survives full page navigation.
- Let the user click a sent `browser-recording.webm` file card in the chat to preview the recording in an in-window modal with native video controls, including for recordings already in session history.
- Keep agent tools unable to send messages, capture screenshots or recordings, clear drawn marks or staged media, or close the overlay.

## Non-goals

- No freehand recognition, OCR, image editing, or DOM mutation.
- No per-annotation comment threads in the overlay; agent tools may still set comments on structured batch items.
- No arbitrary selectors, JavaScript, cookies, storage, credentials, or file/password field interaction.
- No microphone audio, desktop/window recording, or full-frame-rate screen capture; recording is a bounded page-viewport WebM clip.
- No pixel-perfect copy of any third-party icon or artwork; the icons and copy are original.

## UI behavior

- **Toggle:** rendered in the Browser URL bar immediately beside **Go** whenever the guest is ready and a page URL is loaded, so it moves with the Browser chrome instead of covering page content. It is disabled while the page agent is not ready; its title explains the current readiness state. Opening arms pointer mode; closing disarms and hides the overlay chrome.
- **Prompt bubble:** dark rounded auto-growing textarea at the top-left with the placeholder "Tell the agent what to change" and a checkmark/`Enter` save action. Up to 2,000 characters. The text wraps and the bubble grows taller as content increases, up to 160px, then scrolls internally. `Shift+Enter` inserts a newline. Saving shows a short status; **Send** submits.
- **Toolbar:** dark pill centered at the bottom with pointer, pen, rectangle, text, interact, a divider, camera, video, a divider, trash, **Send**, and close. The active tool has a blue background. Tool icons use accessible names and `aria-pressed`; Interact is labeled "Interact with page".
- **Interact:** the circular-target cursor button disarms the page agent (`applyPageTool(null)`) so pointer, keyboard, scroll, and navigation events reach the page normally; no hover label, shield, or selection interception is installed while it is active. It can be chosen with or without a recording, and existing marks/pins remain visible. Choosing pointer, pen, rectangle, or text re-arms that annotation tool. Switching between Interact and annotation never stops a recording.
- **Pointer:** click selects an element and drags beyond a small threshold select a region. The page agent suppresses page clicks while armed.
- **Pen:** drag draws a freehand stroke in document coordinates. Points are sampled by distance and capped at 400 per stroke.
- **Rectangle:** drag draws a blue outlined, lightly filled rectangle; tiny drags are discarded.
- **Text:** click opens an in-page single-line editor at the point; `Enter` commits, `Escape` cancels. Labels are capped at 120 characters and wrap into up to four lines.
- **Screenshot:** the camera button captures the current page viewport PNG immediately, with in-page marks/pins included and all host chrome excluded. It does not require annotations. A staged screenshot shows as pressed and a success status; clicking again replaces it. If annotations exist when **Send** is pressed, a fresh annotated screenshot is captured instead of using the staged one. The toolbar and prompt stay visible and are never part of a capture.
- **Recording:** the video button starts a page-viewport recording from repeated `capturePage()` frames. A recording pill shows elapsed time and **Stop**; the toolbar video button becomes a red stop control. On a successful start the toolbar switches to **Interact with page** so the user can immediately click, type, scroll, or navigate the page. Choosing an annotation tool re-arms it without stopping the recording; choosing Interact resumes page actions. Recording stops on the stop button, on **Send**, or at 30 seconds, and produces a WebM clip (VP9/VP8, 4 fps, up to 1280px wide, no audio). A staged clip is reflected by a ready tint; recording again replaces it. Recording starts only while the overlay is open and is cancelled by closing it, hiding the tab, a main-frame load failure, a guest crash, or an agent tool command. Switching tools, typing in the prompt, and navigating may continue while recording.
- **Trash:** clears drawn marks, the pending selection batch, the staged screenshot, and the staged recording; the prompt remains. It also cancels an in-progress recording.
- **Send:** captures one viewport screenshot whenever the page has drawn marks or structured selections, attaches a staged screenshot/recording, uploads the screenshot through DSH's existing image upload and the recording through DSH's generic session file upload, and sends the prompt plus context through the session prompt API. Prompt-only sends skip capture and upload. Pressing **Send** during recording stops and includes that clip. On success the prompt, marks, batch, screenshot, and recording are cleared and the overlay stays open with the active tool re-armed. On failure all of them remain for retry.
- **Pending pick barrier:** the page-agent event poll and all explicit flushes share one serialized drain chain. **Send** and the camera button await a drain before snapshotting/capturing, and choosing **Interact with page** queues a drain before disarming, so a click made immediately before the button press is included in the structured batch and rendered pins instead of being lost with the picker.
- **Close / Escape:** closes the overlay, cancels an active recording, and disarms the page agent. Marks and already-staged media remain and return when reopened. `Escape` in the page cancels an in-progress drag/text edit before disarming; a further `Escape` emits a cancel event.
- **Precedence:** an agent tool command closes the overlay before executing. Interactive `browser_annotate` opens the overlay in pointer mode, shows the requested-selection status, locks the tools, and closes again when it completes, cancels, times out, or the tab hides/crashes.
- **Navigation/lifecycle:** when no recording is active, full navigation, hidden tabs, crashes, and load failures close the overlay and reset drawn marks; navigation, crashes, and load failures also clear staged media. A full navigation keeps the structured batch and clears marks for the new page; in-page navigation keeps the current agent ready while closing the overlay.
- **Navigation during recording:** the overlay, recording timer, prompt, and active clip stay alive across full and in-page navigation. Full navigation clears page-scoped visual marks and a staged screenshot (the recording keeps the frames already captured and then captures the new page), keeps the structured batch, and re-arms the selected annotation tool after the new page agent injects; Interact stays disarmed on the new page. In-page navigation keeps marks and the page agent ready. A main-frame load failure, hidden tab, crash, or agent command cancels the recording instead.
- **Chat recording preview:** a document-level click handler recognizes `browser-recording*.webm` file cards inside `[data-message-attachments]`. It recovers the exact `FileAttachmentRef` for that message from the card's owning React user-content props (so same-named recordings stay unambiguous), calls the same-origin recording route, creates a Blob URL, and opens a frame-wide modal with a native `<video controls>` element (play/pause, seek, fullscreen). The modal closes on Escape, backdrop click, or the close button and revokes the Blob URL. The file card gets a pointer cursor and hover highlight; other file cards are untouched. MediaRecorder clips lack duration metadata, so the player probes to the end once on `loadedmetadata` and resets to the start, giving a finite duration and working seek bar; playback still proceeds if that probe is unavailable.

## Page-agent API

The event envelope stays at version 1; the agent API handshake becomes version 3.

- `AgentTool = PickMode | 'pen' | 'rect' | 'text'`; `arm(tool)` accepts any of them.
- `AgentApi` adds `clearVisual(): void` and `visualCount(): number`; `arm` widens to `AgentTool`.
- `PageEvent` adds `{ v: 1, type: 'visual', count: number }` (bounded `0..24`).
- Visual marks are owned by the page agent in document coordinates:
  - `{ kind: 'stroke', points: [{ x, y }, ...] }`
  - `{ kind: 'rect', rect: { x, y, width, height } }`
  - `{ kind: 'text', x, y, text }`
- Limits: 24 marks, 400 points per stroke, 120 characters per text label, 2,000 characters per prompt. Further mark attempts emit an `error` event with "Annotation limit reached."
- Visual marks render into an SVG layer inside the existing closed-shadow overlay, under selection pins. Strokes and rectangles get a white underlay and blue foreground for legibility on arbitrary pages; text labels are dark pills with a blue border.
- The v0.2 handshake remains the compatibility gate: pages without API version 3 fail handshake and show the existing retry notice.

## Delivery and privacy

- `sendToSession` accepts `instruction`, `visualAnnotationCount`, `pageTitle`, `explicitScreenshot`, and a recording `{ blob, name?, durationMs, mimeType }`.
- A prompt with no selections, marks, explicit screenshot, or recording is sent as a single text part with no attachments.
- When feedback includes selections or marks, the text starts with `Browser feedback context (v1).`, names the user instruction, states the visual mark count when present, includes redacted page context, and follows with the existing structured selection blocks.
- A visual mark count greater than zero requires a screenshot; a capture or upload failure stops the send and keeps the annotations. An explicit screenshot-only or recording-only message is allowed without a prompt or annotation.
- A recording uploads as a generic session file and appears as a `file` content part after any screenshot file and before the text part. Its context line reports duration, MIME type, and byte size. A recording upload failure returns `recording-upload-failed`, stops the send, and keeps all staged media.
- The recording preview route (`/dsh-browser-annotator/recording`) is GET-only and same-origin authenticated. It accepts only `browser-recording*.webm` references (`sha256:<64 hex>` id, byte count <= 64 MiB), streams verified bytes from DSH's attachment store as `video/webm`, and exposes no arbitrary file path or attachment reader.
- Drawn marks and labels stay in the browser guest and are only exposed through the user-chosen screenshot. Recordings stay in renderer memory as a Blob until the user chooses **Send**. No new network surface, remote assets, or page-content export is added.
- The user instruction is explicit user-authored text; structured selection output and screenshot notes remain bounded and labeled.

## Alternatives considered

- **Draw in host chrome over the webview:** pointer events would not reach the page and host-drawn marks would not appear in `capturePage()`. Rejected.
- **Store visual marks as structured selections:** strokes and labels have no meaningful element/region metadata and would break the shared selection schema. Rejected; marks are carried by the screenshot while pointer selections remain structured.
- **Keep the v0.2 row and add a second toolbar:** duplicated controls and clutter. Rejected; the manual row, panel, comments UI, Add to prompt, Send now, and screenshot checkbox are removed.
- **Host-owned text editor floating over the webview:** a closed-shadow in-page input keeps the editor at the click point and is captured consistently with the page state. Chosen.

## Verification

- Shared validation rejects malformed visual events and bounds counts.
- Component tests cover explicit screenshot capture/send/clear/failure and recording start/stop/send/cancel/retry, including Send during recording and upload failures, switching between Interact and annotation while recording, and recording continuity across navigation.
- Persistence/route tests cover the recording preview handler's method/origin/reference validation, streamed headers and bytes, missing-attachment handling, and client plugin registration. The preview component tests cover file-card reference recovery, loading/ready/error states, native video controls, Blob URL cleanup, Escape/backdrop close, and ignoring non-recording files.
- Delivery tests cover recording-only, screenshot-only, and combined attachments, upload ordering, duration metadata, and `recording-upload-failed`.
- Page-agent Playwright tests cover pointer click vs drag-region, pen/rectangle/text rendering and counts, text cancel, clearing, caps, and existing picking/snapshot/action coverage.
- Component tests cover overlay open/close, tool switching, prompt save and send, visual counts, trash, screenshot failure, prompt-only send, interactive picks, hidden tabs, crashes, and navigation.
- Formatting/delivery tests cover the feedback context header, instruction, visual count, screenshot requirement, and prompt-only text delivery.
