# Inline per-selection comments, close clears selections, Send stages a chat draft

Date: 2026-12-18
Status: Implemented — 2026-12-18

## Intent

Three requested changes to the Browser Annotator feedback overlay:

1. Closing the overlay must clear the pending selections, so their boxes do not
   stay on the page (and do not come back when the overlay is reopened).
2. Replace the single global "Tell the agent what to change" prompt box with a
   small comment text box attached to each selected box: it opens next to the
   box, the highlight stays visible while typing, and a saved comment shows an
   edit (pencil) control that reopens the same text box.
3. **Send** must no longer send a message directly. It must put the feedback
   into the chat composer as a draft (text plus any screenshot / recording
   attachments); the message goes to the agent only when the user presses
   Send in the chat box.

Everything else stays as it is (agent tools, screenshot rules, recording,
visual marks, bridge protocol, navigation/lifecycle behavior).

## 1. Close clears pending selections

- Explicit user close — arrow toggle, Close button, or Escape — clears the
  pending selection batch (items, comments, boxes) after the existing close
  actions (cancel recording, disarm the page tool, close the overlay).
- Because the batch is empty, its selection boxes disappear and reopening the
  overlay starts with no selections. There is no hidden leftover batch.
- Existing behavior for drawn visual marks (pen / rectangle / text), staged
  screenshot, and staged recording is unchanged.
- Automatic close paths (tab hidden, an agent tool command) keep their current
  non-destructive semantics; they are not a user "close".
- The agent's shared pending batch is the same batch, so what remains after an
  explicit close is the same as after Clear for selections: nothing.

## 2. Per-selection inline comment boxes (replace the global prompt)

- Remove the global prompt bubble (`feedbackPrompt`, its textarea, save button,
  commit handler and copy). Per-box comments become the user-authored text sent
  with the feedback.
- After a selection is picked (pointer click, region drag, or the agent's
  interactive pick), a small comment text box opens right next to that box
  inside the page overlay (closed shadow root, same layer as the selection
  boxes, so it scrolls with the page).
- While the text box has focus, the selection box highlight stays drawn.
- The comment is saved with Enter (Shift+Enter inserts a newline) or its
  check control. The box then shows the saved comment, truncated if long, with
  an edit (pencil) button. With an empty comment only the edit button is shown.
- Clicking the edit button reopens the text box next to the box, prefilled with
  the saved comment. Escape cancels the edit and restores the saved text.
- Editing a comment does not change the selection geometry or re-pick anything.
  A click on the page while a comment is being edited first saves that edit and
  then proceeds with the normal annotation action (so a new pick still works).
- The comment is stored in the existing `PendingSelection.comment` field,
  capped at `LIMITS.maxCommentLength` (2,000). It is the same field agent
  annotations already use, so the structured context has the same
  `User comment: "..."` line per selection.
- Page agent owns the transient editor state; the client remains source of
  truth for saved comments. The page emits a bounded comment event when an
  edit is saved. Before the client builds the Send payload it asks the page to
  commit an open edit and drains the event queue, so a comment still being
  typed is not lost.
- Agent tools are unchanged: they can continue to set comments on their own
  batch items; those values are shown in the box's comment chip.

## 3. Send stages a chat-composer draft

- **Send** never calls `session.prompt`. It stages the feedback in the chat
  composer for the same session; the user's own Send in the chat box is what
  sends the message.
- The feedback context is built as today (selection records with per-selection
  comments, page context, visual annotation count, recording metadata), with an
  empty instruction because the global prompt no longer exists. The existing
  screenshot rules stay: a pointer selection or drawn mark captures the
  annotated viewport screenshot; an explicit screenshot or recording is
  attached too.
- Text is added with the composer's `inputActions.insertQuote(text, summary)`
  (the v0.2 Add to prompt behavior): a compact `Page selection` quote appears
  in the existing draft, existing text is preserved, and the exact context
  travels in the sent message.
- Screenshot / recording become real composer draft attachments: create
  browser `File`s, register them with the DSH conversation service
  (`createDrafts(sessionId, files, uploadImages)`), then append the returned
  ids with `inputActions.addAttachments(ids)`. The composer shows its normal
  attachment chips and owns their upload; the message still goes only on the
  user's Send in the chat box.
- Order and rollback: capture the screenshot first; create drafts and add the
  attachments; insert the quote. If any step is refused, remove/release what
  this Send added and leave the batch, overlay and media untouched, showing an
  existing error message (`insert-unavailable`, `insert-rejected`,
  `context-too-large`, capture failure, ...).
- On success: clear the selection batch (and its boxes/comments), visual marks
  and staged media as a successful Send does today; close the overlay. The
  chat box keeps the staged draft and attachments.
- The plugin needs the DSH conversation service passed to the Browser tab
  component alongside the standard `inputActions` prop. Its types are added to
  the plugin's local `dsh-types.ts` (no runtime dependency added).

## Approaches considered

- **Inline comment UI:** render inside the existing closed-shadow page overlay
  (chosen) vs. a React layer positioned over the webview in the host. The page
  overlay already places boxes in document coordinates, follows scrolling, and
  owns the highlight; a host layer would have to mirror scroll/reflow state and
  could drift or block the page. Chosen: page overlay.
- **Send destination:** stage through the DSH composer APIs (chosen) vs. call
  `session.prompt` and fake a composer draft. Only real composer APIs create
  undoable draft text, attachment chips, and the normal user-controlled Send;
  direct send cannot satisfy the request. Chosen: `insertQuote` +
  `conversation.createDrafts` + `inputActions.addAttachments`.
- **Comment state:** one active local editor in the page agent that emits a
  saved comment (chosen) vs. piping every keystroke through the client and
  re-sending marks. The page-local editor keeps focus/caret and the highlight
  stable; saved comments still live in the client batch.

## Non-goals

- No changes to agent tools, the Host bridge, page snapshot/annotation schemas,
  recording capture, screenshot capture, navigation, checkpoints, or agent
  approval policy.
- No new permissions, network access, storage, or runtime dependencies.
- No change to drawn visual marks or staged media on close.
- The global prompt is replaced rather than kept: comments per selection are
  the only user-written text.

## Verification

- Update/extend unit tests (selection state, validation of the comment event,
  delivery/staging function), component tests (toggle/close/Escape clear,
  per-selection comment events, Send stages and does not call prompt, rollback
  paths), and Playwright page-agent tests (comment editor opens beside a new
  mark and keeps the box; save chip + edit button; edit reopens prefilled;
  event is emitted; marks stay through editing).
- Run `npm run check` with Node 24.22.3 (bundled) and keep committed
  `lib/`/`dist/` in sync with the build.
- Update README/CHANGELOG text that describes the removed prompt and direct
  Send.
