# Floating feedback overlay for the native Browser

Date: 2026-12-17
Status: implemented on `feat/floating-feedback-overlay`

## Summary

Version 0.3 replaces the v0.2 manual annotation row and selection panel with a floating feedback overlay inside the built-in Browser surface. The page stays the primary canvas: a circular pointer toggle beside **Go** in the URL bar opens a prompt bubble and a bottom toolbar for pointer selection, freehand drawing, rectangles, text labels, clearing, and sending. Agent tools continue to use the shared selection batch and the same Browser webview.

## Goals

- Match the reference visual-feedback workflow: a small circular annotation control beside the URL bar's **Go** button, a "Tell the agent what to change" prompt bubble, and a bottom pill toolbar with pointer, pen, rectangle, text, trash, Send, and close.
- Keep the overlay chrome in the Browser host surface and render page marks in the existing closed-shadow page overlay, so marks survive close/reopen and appear in the viewport screenshot.
- Keep pointer selections structured: click selects an element, drag selects a region; these join the same pending batch that agent tools read and write.
- Let **Send** share a user instruction, an annotated screenshot, and structured selection context in one user message. A prompt with no annotations is sent as plain text.
- Keep agent tools unable to send messages, capture screenshots, clear drawn marks, or close the overlay.

## Non-goals

- No freehand recognition, OCR, image editing, or DOM mutation.
- No per-annotation comment threads in the overlay; agent tools may still set comments on structured batch items.
- No arbitrary selectors, JavaScript, cookies, storage, credentials, or file/password field interaction.
- No pixel-perfect copy of any third-party icon or artwork; the icons and copy are original.

## UI behavior

- **Toggle:** rendered in the Browser URL bar immediately beside **Go** whenever the guest is ready and a page URL is loaded, so it moves with the Browser chrome instead of covering page content. It is disabled while the page agent is not ready; its title explains the current readiness state. Opening arms pointer mode; closing disarms and hides the overlay chrome.
- **Prompt bubble:** dark rounded auto-growing textarea at the top-left with the placeholder "Tell the agent what to change" and a checkmark/`Enter` save action. Up to 2,000 characters. The text wraps and the bubble grows taller as content increases, up to 160px, then scrolls internally. `Shift+Enter` inserts a newline. Saving shows a short status; **Send** submits.
- **Toolbar:** dark pill centered at the bottom with pointer, pen, rectangle, text, a divider, trash, **Send**, and close. The active tool has a blue background. Tool icons use accessible names and `aria-pressed`.
- **Pointer:** click selects an element and drags beyond a small threshold select a region. The page agent suppresses page clicks while armed.
- **Pen:** drag draws a freehand stroke in document coordinates. Points are sampled by distance and capped at 400 per stroke.
- **Rectangle:** drag draws a blue outlined, lightly filled rectangle; tiny drags are discarded.
- **Text:** click opens an in-page single-line editor at the point; `Enter` commits, `Escape` cancels. Labels are capped at 120 characters and wrap into up to four lines.
- **Trash:** clears drawn marks and the pending selection batch; the prompt remains.
- **Send:** captures one viewport screenshot whenever the page has drawn marks or structured selections, attaches it through DSH's existing image upload, and sends the prompt plus context through the session prompt API. Prompt-only sends skip capture and upload. On success the prompt, marks, and batch are cleared and the overlay stays open with the active tool re-armed. On failure the prompt, marks, and batch remain.
- **Close / Escape:** closes the overlay and disarms the page agent. Marks remain in the page and return when reopened. `Escape` in the page cancels an in-progress drag/text edit before disarming; a further `Escape` emits a cancel event.
- **Precedence:** an agent tool command closes the overlay before executing. Interactive `browser_annotate` opens the overlay in pointer mode, shows the requested-selection status, locks the tools, and closes again when it completes, cancels, times out, or the tab hides/crashes.
- **Navigation/lifecycle:** full navigation, hidden tabs, crashes, and load failures close the overlay and reset drawn marks. A full navigation keeps the structured batch and clears marks for the new page; in-page navigation keeps the current agent ready while closing the overlay.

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

- `sendToSession` accepts `instruction`, `visualAnnotationCount`, and `pageTitle`.
- A prompt with no selections or marks is sent as a single text part with no screenshot.
- When feedback includes selections or marks, the text starts with `Browser feedback context (v1).`, names the user instruction, states the visual mark count when present, includes redacted page context, and follows with the existing structured selection blocks.
- A visual mark count greater than zero requires a screenshot; a capture or upload failure stops the send and keeps the annotations.
- Drawn marks and labels stay in the browser guest and are only exposed through the user-chosen screenshot. No new network surface, remote assets, or page-content export is added.
- The user instruction is explicit user-authored text; structured selection output and screenshot notes remain bounded and labeled.

## Alternatives considered

- **Draw in host chrome over the webview:** pointer events would not reach the page and host-drawn marks would not appear in `capturePage()`. Rejected.
- **Store visual marks as structured selections:** strokes and labels have no meaningful element/region metadata and would break the shared selection schema. Rejected; marks are carried by the screenshot while pointer selections remain structured.
- **Keep the v0.2 row and add a second toolbar:** duplicated controls and clutter. Rejected; the manual row, panel, comments UI, Add to prompt, Send now, and screenshot checkbox are removed.
- **Host-owned text editor floating over the webview:** a closed-shadow in-page input keeps the editor at the click point and is captured consistently with the page state. Chosen.

## Verification

- Shared validation rejects malformed visual events and bounds counts.
- Page-agent Playwright tests cover pointer click vs drag-region, pen/rectangle/text rendering and counts, text cancel, clearing, caps, and existing picking/snapshot/action coverage.
- Component tests cover overlay open/close, tool switching, prompt save and send, visual counts, trash, screenshot failure, prompt-only send, interactive picks, hidden tabs, crashes, and navigation.
- Formatting/delivery tests cover the feedback context header, instruction, visual count, screenshot requirement, and prompt-only text delivery.
