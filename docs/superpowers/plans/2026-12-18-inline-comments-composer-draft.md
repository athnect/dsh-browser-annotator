# Inline Per-Selection Comments + Composer Draft Send Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close clears pending selections, each selection gets an inline page comment editor with an edit control, and Send stages a DSH chat-composer draft instead of sending directly.

**Architecture:** Page-agent closed-shadow overlay renders each selection box plus its comment editor/chip and emits a bounded `comment` PageEvent when an edit is saved. The client stores that comment on `PendingSelection.comment` and sends marks (geometry + comment) back to the page. `Send` builds the same feedback context as before and hands it to the DSH composer through `inputActions.insertQuote`, `conversation.createDrafts`, and `inputActions.addAttachments`; no `session.prompt` call.

**Tech Stack:** TypeScript, React 19, Electron webview guest, vitest + @testing-library/react, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-18-inline-comments-composer-draft-design.md](../specs/2026-12-18-inline-comments-composer-draft-design.md)

## Global Constraints

- Node engine floor is `>=24.15.0`; run commands with the bundled Node 24.22.3 (prepend `C:\Users\sures\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin` to PATH) because the PATH Node is 24.11.
- No runtime dependencies, no network calls, no new permissions. Follow the repository runtime guards (no `fetch(`, `WebSocket`, remote URL literals in runtime files).
- `LIMITS.maxCommentLength` is 2000; `LIMITS.maxItems` is 12; comments stay in `PendingSelection.comment`.
- Keep `AGENT_API_VERSION` at 3 and the bridge envelope at v1 — only additive PageEvent type / AgentApi method.
- Do not change agent tools, recording, screenshot capture, navigation, checkpoints, or approval policy.
- `lib/` and `dist/` are committed build artifacts: run `npm run build` after source changes, and `npm run check` at the end.

## Review Focus

- A comment still focused when the user presses Send → it must be committed before the context is built (`commitCommentEdit()` then drain); test in Task 4.
- User already has chat draft text → staging must append the quote and keep the old text; test in Task 3/4.
- Composer refuses `addAttachments` or `insertQuote` (busy phase/composer block) → nothing partially staged, batch/media stay; test in Task 3/4.
- Clicking another element while a comment textarea is open → prior comment is saved, new selection opens its own editor; test in Task 2.
- Saving an empty comment, or a comment with newlines, then re-editing via the pencil button (also after clear → new orders restart at 1); test in Task 2.
- A new selection arrives via an agent interactive pick → the new box gets its editor (same flow as a pointer pick). Covered by Task 2 page-agent test.
- Send with only drawn marks / screenshot / recording (no selections) still stages text and attachments; test in Task 3/4.

---

### Task 1: Comment data in the shared contract and validation

**Files:**
- Modify: `src/shared/contract.ts`
- Modify: `src/shared/validate.ts`
- Modify: `src/client/selection-state.ts`
- Test: `tests/unit/validate.test.ts`, `tests/unit/selection-state.test.ts`

**Interfaces:**
- Produces `SelectionMark.comment?: string`.
- Produces `PageEvent` member `{ v: 1; type: 'comment'; order: number; comment: string }`.
- Produces `AgentApi.commitCommentEdit(): void`.
- `marksForUrl` adds `comment: item.comment` to every mark.

- [ ] **Step 1: Add failing validation tests** in `tests/unit/validate.test.ts`: `parseAgentDrain` accepts `[{ v: 1, type: 'comment', order: 2, comment: 'Make it blue' }]`; accepts `comment: ''`; rejects an extra key, a negative or fractional `order`, and a comment longer than `LIMITS.maxCommentLength`.
- [ ] **Step 2: Add a failing `marksForUrl` test** in `tests/unit/selection-state.test.ts` asserting the returned mark carries the item `comment`.
- [ ] **Step 3: Implement** the `SelectionMark.comment?` field, the `comment` PageEvent member, and `commitCommentEdit()` on `AgentApi` in `src/shared/contract.ts`. Extend `parsePageEvent` in `src/shared/validate.ts` with a `hasShape({required: ['v','type','order','comment']})` branch: finite non-negative integer order, comment is a string ≤ `LIMITS.maxCommentLength`. Return `comment: item.comment` from `marksForUrl`.
- [ ] **Step 4: Run** `npx vitest run tests/unit/validate.test.ts tests/unit/selection-state.test.ts` — all pass.
- [ ] **Step 5: Commit**: `git add src/shared/contract.ts src/shared/validate.ts src/client/selection-state.ts tests/unit/validate.test.ts tests/unit/selection-state.test.ts; git commit -m "feat: add per-selection comment contract and validation"`.

### Task 2: Page-agent inline comment editor

**Files:**
- Modify: `src/page-agent/overlay.ts`, `src/page-agent/pick.ts`
- Test: new `tests/page-agent/comments.spec.ts` (Playwright; reuse the `picking.html` fixture and inject `dist/page-agent.js` as other page-agent specs do).

**Interfaces:**
- `new Overlay(document, callbacks?: { onCommentCommit?(order: number, comment: string): void })`.
- `Overlay.setMarks(marks)` now draws a comment chip (saved comment + pencil edit button) or the open editor (textarea + ✓) beside each mark.
- `Overlay.commitCommentEdit(): void`, `Overlay.isEditingComment(): boolean`, `Overlay.isCommentUiPoint(clientX: number, clientY: number): boolean`.
- `pick.ts` maps `overlay.onCommentCommit(order, comment)` to `emit({ v: 1, type: 'comment', order, comment })`; `api.commitCommentEdit` calls `overlay.commitCommentEdit`.
- `sanitizeMarks` keeps `comment` (string, capped to `LIMITS.maxCommentLength`, default absent → `''` in overlay).

**Behaviour steps the tests pin:**
- [ ] **Step 1: Write failing Playwright tests** in `tests/page-agent/comments.spec.ts`:
  - `setMarks([{ order: 1, scope: 'element', rect: {…}, comment: '' }])` → host attribute `data-comment-editing` is `'1'` and `data-mark-count` stays `'1'` (box highlight is still drawn). Type `Make it blue`, press Enter → `drain()` returns one `{ type: 'comment', order: 1, comment: 'Make it blue' }` event and `data-comment-editing` is `''` (plus `data-comment-count` `'1'`).
  - Focus lands on the edit button after save; pressing Enter reopens the editor (`data-comment-editing` `'1'`); Ctrl+A + type + Enter commits the replacement.
  - Shift+Enter keeps a newline inside the saved comment (context JSON quoting is unchanged).
  - With a comment editor open, clicking another page element keeps the existing pick flow: the pending comment is committed first, then a `pick` event is drained; the previous box text was not lost.
  - `clearMarks()` then `setMarks` again with order 1 (same as a clear → new pick) auto-opens a fresh editor.
  - `setMarks` called with an identical array does not steal focus or reopen an editor.
- [ ] **Step 2: Run** the spec after `npm run build` — new tests fail (no comment UI/event yet).
- [ ] **Step 3: Implement** the overlay comment UI: absolute document-coordinate container placed right of the box, else left, else below; inline styles; textarea placeholder `Tell the agent what to change`; maxLength = `LIMITS.maxCommentLength`; save (✓) button; pencil SVG edit button (aria-label `Edit comment`); comment text chip. Enter (no Shift) saves; Shift+Enter newline; Escape cancels to the saved text. Newly appearing orders auto-open the editor (last new order); order tracking resets when `setMarks([])` or reset on clear. After commit update local marks before re-render, call `onCommentCommit`, then focus the edit button for that order. Add host attributes `data-comment-editing` (order or empty) and `data-comment-count`.
- [ ] **Step 4: Wire `pick.ts` guards**: pointer/key handlers return early for `overlay.isCommentUiPoint` / while `isEditingComment()` so textarea, buttons, and keys work; any pointerdown outside the comment UI calls `overlay.commitCommentEdit()` before the normal annotation action; `onSuppressOnly` also ignores comment-UI points. `pauseForCapture()`/`clearMarks()` reset editor state. Implement `api.commitCommentEdit`.
- [ ] **Step 5: Run** `npm run build` and `npx playwright test tests/page-agent/comments.spec.ts tests/page-agent/marks.spec.ts tests/page-agent/picking.spec.ts` — all pass.
- [ ] **Step 6: Commit**: `git add src/page-agent/overlay.ts src/page-agent/pick.ts tests/page-agent/comments.spec.ts; git commit -m "feat: add inline per-selection comment editor to the page agent"`.

### Task 3: Composer staging delivery function (no UI switch yet)

**Files:**
- Modify: `src/client/dsh-types.ts`, `src/client/index.tsx`, `src/client/delivery.ts`
- Test: `tests/unit/delivery.test.ts` (replace the `sendToSession` describe with `stageFeedbackInComposer`; keep `buildQuoteSummary`, `addToPrompt`, `blobFromPngDataUrl` tests).

**Interfaces:**
- In `dsh-types.ts`:
  - `InputActions` gains `addAttachments(ids: readonly string[]): boolean`, `removeAttachment(id: string): boolean` beside `insertQuote`.
  - `interface DraftAttachment { readonly id: string }`
  - `interface ConversationService { createDrafts(sessionId: string, files: readonly File[], uploadImages: boolean): readonly DraftAttachment[]; releaseDraftAttachments(attachments: readonly DraftAttachment[]): void; releaseDraftAttachment(id: string): void }`
  - `BrowserTabProps.conversation?: ConversationService`; `DshClientContext.conversation: ConversationService`; `SessionFace.getSnapshot?(): { subagent: unknown }`.
- `delivery.ts`:
  - `type StageFailure = 'empty' | 'context-too-large' | 'capture-failed' | 'composer-unavailable' | 'attachment-rejected' | 'insert-rejected'`
  - `type StageFeedbackResult = { ok: true } | { ok: false; reason: StageFailure }`
  - `stageFeedbackInComposer(options: StageFeedbackOptions): Promise<StageFeedbackResult>` where options are `items`, `currentPageUrl`, `pageTitle?`, `visualAnnotationCount?`, `sessionId`, `inputActions?`, `conversation?`, `uploadImages: boolean`, `includeScreenshot: boolean`, `explicitScreenshot?`, `captureScreenshot?`, `recording? {blob, name?, durationMs, mimeType}`. Remove `sendToSession` and its old failure names.
- `index.tsx`: add `conversation` to the nested `ctx.inject([...])` list and pass it through the Browser slot's `inject()` result.

**Steps:**
- [ ] **Step 1: Write failing unit tests** in `tests/unit/delivery.test.ts` with fake `inputActions` (`insertQuote`, `addAttachments`, `removeAttachment`) and fake `conversation` (`createDrafts` returns `{id: 'draft-1'}` etc.; `releaseDraftAttachments`, `releaseDraftAttachment` spies):
  - empty options → `empty`, no capture, no calls; context-too-large → before capture; invalid visual count → context-too-large.
  - inputActions missing → `composer-unavailable` before capture/creates; file needed and conversation missing → same.
  - selection with comment + screenshot: text contains `Browser feedback context (v1).` and the `User comment: "…"` line; `captureScreenshot` called once; `createDrafts(sessionId, [File], uploadImages)` gets a `browser-annotator.png` PNG File with the blob bytes; `addAttachments(['draft-1'])`; `insertQuote(text, summary)` with label `Page selection`; success.
  - no screenshot requested → no capture, `createDrafts` not called for text-only; only `insertQuote(text, summary)`.
  - explicit screenshot without items (and drawn-marks flow) → text includes screenshot/visual lines, attachment created.
  - recording → 2 files in order [screenshot, browser-recording.webm], text has `Recording:` line; text-only recording works.
  - `addAttachments` returns false → `attachment-rejected`, `releaseDraftAttachments(drafts)` called, `insertQuote` NOT called.
  - `insertQuote` returns false after attachments added → `insert-rejected`, `removeAttachment('draft-1')` and release called.
  - screenshot capture failure → `capture-failed` with no drafts created.
  - existing draft text is preserved: simulate an `insertQuote` spy holding existing `'hello '` and expect that it is called with text while the fake keeps the old text; assert quote insertion is one call (the function must never call `setDraft`/`session.prompt`; type has no such call).
- [ ] **Step 2: Run** `npx vitest run tests/unit/delivery.test.ts` — new tests fail to import.
- [ ] **Step 3: Implement** types in `dsh-types.ts`, the conversation injection pass-through in `index.tsx`, and `stageFeedbackInComposer` in `delivery.ts` (text building reuses the current logic with `instruction: ''`; screenshot/recording files; draft creation; add attachments; insert quote; rollback as above).
- [ ] **Step 4: Run** the delivery unit tests — pass; `npm run typecheck`.
- [ ] **Step 5: Commit**: `git add src/client/dsh-types.ts src/client/index.tsx src/client/delivery.ts tests/unit/delivery.test.ts; git commit -m "feat: stage feedback in the chat composer instead of sending"`.

### Task 4: Client wiring — prompt removal, per-selection comments, close clears, Send stages

**Files:**
- Modify: `src/client/BrowserAnnotatorBody.tsx`, `src/client/FeedbackOverlay.tsx`, `src/client/styles.ts`, `src/client/copy.ts`
- Test: `tests/client/browser-harness.tsx`, `tests/client/browser-annotator.test.tsx` (and any other client test that refers to the prompt).

**Interfaces:**
- `FeedbackOverlayProps` drops `prompt`, `onPromptChange`, `onCommitPrompt`; the overlay renders no global prompt textarea.
- `BrowserAnnotatorBody` handles `PageEvent` `comment` (by `order` → `changeComment(batch, item.id, comment)`, update refs/state) and `marksSignature` includes `item.comment` so saved comments reach the page via `setMarks`.
- New `AGENT_COMMIT_COMMENT` snippet calling `api.commitCommentEdit()`.
- `handleSendFeedback` calls it before draining; then calls `stageFeedbackInComposer` with `inputActions`, `conversation` from props, `uploadImages` from `sessions.binding(sessionId)?.session.getSnapshot?.().subagent === null` (default true when snapshot missing), `includeScreenshot`/`explicitScreenshot`/`captureScreenshot`/`recording` as today. On success: clear batch, visual marks, media, close feedback. On failure: unchanged batch/media/overlay and `sendFailureText` mapping (`composer-unavailable` → `send.composerUnavailable`, `attachment-rejected` → `send.attachmentRejected`, `insert-rejected` → `send.insertRejected`).
- Explicit user close (toggle close branch, `handleCloseFeedback`, page-agent `cancel` branch when not interactive) also clears the selection batch. `closeFeedback` itself stays non-clearing for tab-hidden/agent-command paths.
- Remove prompt state/refs/handlers (`feedbackPrompt`, `feedbackPromptRef`, `handlePromptChange`, `handleCommitPrompt`) and prompt styles/copy; update `feedback.empty` copy to not mention the prompt; add the three new send error strings.

**Steps:**
- [ ] **Step 1: Update the test harness**: `inputActions` gets `insertQuote`, `addAttachments` (option `addAttachmentsResult`), `removeAttachment`; add `conversation` fake with `createDrafts` producing `{id: 'draft-1', …}` and spies `releaseDraftAttachments`/`releaseDraftAttachment`; expose them on `BrowserHarness`; keep `sessionPrompt` spy but assert it is never called on Send.
- [ ] **Step 2: Rewrite/add component tests** for: prompt no longer rendered; new `comment` event updates `data-selection-count` comment marks and marks payload includes the comment; toggle/Close/Escape clear `data-selection-count` to 0 (and reopening shows 0); hide-tab close keeps batch; Send stages: `inputActions.insertQuote` called with context text + summary (no `session.prompt`), `createDrafts` gets the PNG/WebM Files and `addAttachments` called, batch cleared and overlay closed; capture failure / insert rejected / attachment rejected keep state and show the mapped error; screenshot-only and recording-only have text attachment staging; clicking Send right after a click drains the pick; clicking Send with no input shows the updated `feedback.empty`; drawn marks/screenshots/recording still clear after success.
- [ ] **Step 3: Run** `npx vitest run tests/client` and `npm run typecheck` to see failures; then implement the client changes in `BrowserAnnotatorBody.tsx`, `FeedbackOverlay.tsx`, `styles.ts`, `copy.ts`.
- [ ] **Step 4: Run** `npx vitest run tests/client tests/unit` and `npm run typecheck` — pass.
- [ ] **Step 5: Commit**: `git add src/client/BrowserAnnotatorBody.tsx src/client/FeedbackOverlay.tsx src/client/styles.ts src/client/copy.ts tests/client; git commit -m "feat: per-selection comments and draft staging in feedback overlay"`.

### Task 5: Docs, build artifacts, full verification

**Files:**
- Modify: `README.md`, `CHANGELOG.md`
- Build: `lib/index.js`, `lib/client.js`, `dist/page-agent.js`
- Spec: mark `docs/superpowers/specs/2026-12-18-inline-comments-composer-draft-design.md` as implemented.

**Steps:**
- [ ] **Step 1: Update README** sections that say Send sends directly / the global prompt bubble: describe per-selection inline comments + edit pencil, close clears selections, Send stages a chat-composer draft (text as Page selection quote + draft attachments) and the user's own Send in the chat box delivers it. Adjust Limits/Privacy notes that mention the prompt (e.g. change instruction cap) and mention comments cap stays 2,000.
- [ ] **Step 2: Add a CHANGELOG entry** at the top for the change (no version bump unless already planned).
- [ ] **Step 3: Run** `npm run build` (with bundled Node 24.22.3 PATH) to regenerate `lib/` + `dist/`.
- [ ] **Step 4: Run full** `npm run check` — typecheck, guards, tests (vitest + Playwright), build drift. All green.
- [ ] **Step 5: Review the diff** (`git status`, `git diff --stat`) for stray files; commit docs/build: `git add ...; git commit -m "docs: document inline comments and composer draft send"`.
