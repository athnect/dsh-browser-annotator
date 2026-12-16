# Browser Annotator: design

Status: approved for implementation, 2026-12-16.

Owner decisions recorded on 2026-12-16:

- Approach A: a plugin-owned Annotator tab in DSH Desktop, with no plugin
  server or Host behavior.
- Name and package: `dsh-browser-annotator`.
- Distribution: installed from the public GitHub repository; no npm release is
  required for version 1.
- License: MIT.
- Public GitHub owner and repository: `athnect/dsh-browser-annotator`
  (`https://github.com/athnect/dsh-browser-annotator`).
- The dependency on the DSH Desktop guest-lease browser bridge is accepted,
  with capability gating and per-release smoke tests as described below.

Target: DeepSeek Harness (DSH) Desktop 0.3.x on Windows, Ubuntu, and macOS.

Delivery: a standalone public GitHub repository, installable as a DSH plugin
from that repository, with a free and open-source license. The project is
generic; its only organization reference is the public GitHub repository
owner and URL. It contains no internal hostnames, account identifiers,
absolute machine paths, or private links.

Visual reference: [design preview](../../assets/design-preview.png). The
preview shows the optional screenshot enabled for illustration; its default is
off.

## Why

DSH Desktop can display a web page beside a conversation, but a user who wants
to point at something on that page has to describe it in prose or paste a
screenshot. The public selector plugins reviewed for this design solve parts of
that problem, but each carries a cost that matters here: a loopback server or
proxy, a custom Host route, coupling to another plugin's private DOM, a
platform-specific native helper, a browser extension, or a fallback that only
works in a web iframe.

This project gives one precise job to one small plugin: open a page in a
plugin-owned Annotator tab, pick elements or regions, optionally comment on
them, and put that selection into the conversation. It is local, has no
server, and runs the same code on all three desktop operating systems.

## Goals

1. An additive **Annotator** tab in the DSH Desktop right sidebar. It owns its
   own webview and does not take over the built-in Browser tab type.
2. Choose an element, drag a region, or build a batch of several selections.
   Each selection can carry one comment.
3. Put a selection into context in two explicit ways:
   - **Add to prompt** inserts one quote into the composer draft through the
     existing composer API.
   - **Send now** sends one user-role message through the existing Session
     prompt API, optionally with one viewport screenshot.
4. Produce a compact, stable, human-readable context block with useful
   locators, element facts, and a clear separation between untrusted page
   evidence and user-authored comments.
5. Remain fully local in use: no plugin-owned server, listener, route, port,
   subprocess, extension, telemetry, update check, remote font, or CDN asset.
   The only network activity is the webview loading the page the user chose
   and DSH's existing attachment upload route when the user sends a screenshot.
6. Work on Windows first, then Ubuntu, then macOS, from one code path with no
   native modules or OS-specific scripts.
7. Make the repository safe and pleasant to contribute to publicly: the MIT
   license, English-only source and documentation, tests, CI on all three
   operating systems, and contribution and security policies.
8. Keep every authored file free of CJK characters and free of copied code,
   strings, icons, screenshots, or documentation from prior plugins.

## Non-goals for version 1

- Selecting elements inside iframes. The iframe element itself is selectable;
  its contents are not. Open shadow roots are supported; a closed shadow root
  is not penetrable and its host element is selected.
- Live CSS editing, style workbenches, drawing tools, accessibility audits,
  bug recording, design overlays, or source-code edits.
- External-browser support: no Chrome, Edge, or Firefox extension, no CDP, no
  native messaging host.
- DSH Web support. Cross-origin pages in an iframe cannot be scripted from the
  parent without a local proxy or extension, and both conflict with the
  no-server requirement.
- Model-facing tools, a Host prompt section, post-edit verification tools, or
  server-side pending state.
- Persisting a pending batch across an application restart or after its tab is
  closed. A sent message is durable; unsent selections are not.
- Opener-dependent popup flows (`window.open` with cross-window messaging).
  Approved popup URLs open in a new Annotator tab; the opener relationship is
  not preserved.
- Translations. The plugin is English-only by requirement.
- Global OS hotkeys, native screen capture, or clipboard history.

## Anti-goals

- Copying source, comments, strings, icons, screenshots, or documentation from
  another plugin. Prior art is read for design lessons only.
- Private organization information: internal hostnames, internal account
  identifiers, secrets, absolute machine paths, or links to private resources
  anywhere in the public repository. The public GitHub owner and repository
  URL are allowed.
- Any runtime request made by plugin code: no `fetch`, XHR, WebSocket,
  EventSource, beacon, DNS lookup, update check, or analytics.
- A local server, proxy, custom Host route, listener, or subprocess.
- Injecting into a page the user did not open in the Annotator, or reading any
  other webview.
- Treating page-provided text as instructions, or putting raw page HTML into
  the DSH UI as markup.
- Reading cookies, storage, headers, credentials, or form values.
- Sending or uploading anything without an explicit user action.

## Constraints

- **DSH Desktop 0.3.x** is the target. The tab uses these public client
  surfaces: the Desktop guest-lease bridge (`window.dshDesktop.browser`), the
  right-sidebar tab registry and tab-body slot, `inputActions` from the
  session-scoped tab slot, `ctx.sessions` for prompt submission, `ctx.fileUpload`
  for the optional screenshot, and `ctx.locale` for copy.
- **Host capability, not a documented plugin API.** The Annotator uses the same
  Desktop guest-lease bridge as the built-in Browser. It treats that bridge as
  an optional host capability: it checks the bridge and its protocol version,
  registers no Annotator UI when they are unavailable, and runs a release smoke
  test against every DSH Desktop build the README lists. A host change that
  breaks the lease or webview injection is a release blocker. The initial
  tested baseline is DSH Desktop 0.3.0-rc.2.
- **Client-only behavior.** The bundle's Host half is an empty mount row. The
  plugin registers no Host tools, prompt sections, services, routes, or
  listeners.
- **Page script isolation.** The page agent is injected with
  `webview.executeJavaScript`. No preload, Node API, or Electron object is
  exposed to the guest. The page cannot call into the plugin.
- **One bundle.** The page-agent script is bundled into the client artifact.
  There is no extra asset route and nothing to fetch at run time.
- **Runtime dependencies: none.** React comes from the DSH client module table.
  Build and test tooling use public packages only. No non-public DSH package
  is required to build the repository; local type declarations cover the small
  DSH surface the plugin uses.
- **Pages:** HTTP and HTTPS only, with an absolute URL. File, data, blob,
  JavaScript, extension, and browser-internal pages are rejected before load.
- **Host availability:** when the Desktop guest-lease bridge is absent, the
  plugin registers no Annotator UI and does nothing.
- **Language and license:** all authored text is English; no CJK characters
  anywhere in the repository. The license is MIT.

## Approaches considered

- **A. Plugin-owned Annotator tab, client-only (chosen by the owner on
  2026-12-16).** The plugin registers a new right-sidebar tab type, acquires a
  Desktop browser guest lease, owns its webview, and injects a self-contained
  page agent. It uses only existing DSH client services to add context. This
  needs no server, no other plugin, and no extension, and the Electron path is
  the same on Windows, Ubuntu, and macOS. The costs are that the plugin must
  supply its own small browser toolbar and that selections cannot come from
  existing Browser tabs or external browsers.
- **B. Browser extension plus a thin DSH companion.** This reaches the user's
  everyday browser on all three operating systems, but requires extension
  installation and a local handoff. Without a local bridge, the handoff falls
  back to clipboard or native messaging; native messaging adds per-OS
  installation and browser-specific work.
- **C. Inject into the existing DSH browser webview.** This gives the most
  familiar surface, but depends on another plugin's private DOM and breaks
  when that plugin or the host shell changes. It cannot be standalone.

Option A is the only option that satisfies local-only, no-server, no native
code, and standalone in one design.

## Product behavior

### Entry point and layout

The plugin adds one page tab type with kind `browser-annotator`, registered
under the implementation id `dsh-browser-annotator`, titled **Annotator**, with
an original viewfinder-and-pointer icon. It adds a guide entry with id
`annotator` for that type. It does not claim the built-in `browser` kind or any
existing command.

The tab body, designed for narrow right-sidebar widths, contains:

1. **Browser toolbar** - Back, Forward, Reload, a URL field, and a Go action.
   It follows the host's control sizes and theme tokens.
2. **Annotator toolbar** - `Pick element`, `Pick region`, an active-mode
   indicator, and `Clear` while a batch exists. `Pick element` and
   `Pick region` are toggle buttons; pressing Escape or the active button stops
   picking.
3. **Page surface** - the plugin-owned webview. While picking is active, the
   page agent draws a translucent outline, a small label for the hovered
   element, and a small "Picking element - Esc to stop" pill. Pending
   selections on the current page get numbered pins and, for regions, a dashed
   outline.
4. **Selections panel** - a scrollable list of cards above the composer dock.
   A card shows its number, whether it is an element or a region, a short
   label, its locator hint, and a comment field. It has a remove control. The
   panel header shows the count and `Clear`.
5. **Batch footer** - an `Include screenshot` checkbox (off by default) and the
   two actions `Add to prompt` and `Send now`.

The empty state explains the two modes in one short line and says that nothing
is sent until the user acts. All visible controls have accessible names, a
visible focus style, and no hover-only behavior.

### Picking elements

`Pick element` arms the mode. The page agent listens to pointer movement at
the document level, finds the topmost element at the pointer (descending into
open shadow roots), and draws a highlight in its own shadow-root overlay. The
highlight never intercepts pointer events.

A click adds the element as a pending selection. Picking stays armed so the
user can select several elements quickly. While armed, pointer, mouse, and
click events are stopped in the capture phase so links, buttons, and forms on
the page do not activate. Escape and the toolbar toggle stop picking. Hidden
elements are not selectable because the agent uses hit-testing. The page's
own UI is never modified; all overlay nodes live inside one host element with
a closed shadow root.

### Picking regions

`Pick region` arms a drag-to-select mode. A pointer drag paints a rectangle
while the pointer is down; releasing adds one region item and stays armed.
A click without movement does nothing. Escape cancels an in-progress drag and
then, if pressed again, stops the mode.

A region item records its rectangle in viewport CSS pixels. It also records a
bounded list of visible text whose client rectangles intersect the region, so
the context still makes sense when the optional screenshot is not used.

### Pending selections

Selections are local component state for one Annotator tab. Each item has a
stable client-side id, an order number, its page URL and title, page viewport
facts, its selection kind, its locator candidates, optional element facts,
and its user comment.

The batch can span pages: navigating or opening a link in the same Annotator
tab does not discard pending selections, and every item keeps the page it came
from. The page overlay shows pins only for items whose page URL matches the
current page. The panel labels items from another page as such. Navigating
while a pick mode is armed stops the mode; the user must arm it on the new
page.

Removing an item removes its pin. `Clear` removes the whole batch. Closing the
tab discards unsent selections; sending or adding to the prompt clears the
batch after success.

The tab type is registered with `keepMounted: true` and `multiple: true`.
Hiding the tab, collapsing the sidebar, docking or floating it, or switching
Sessions keeps the webview, the guest lease, and the pending batch alive.
Closing the tab or unloading the plugin releases all three. A hidden tab stops
any armed pick mode; the pending batch and the page remain. The memory cost of
a hidden webview is accepted for this continuity and is bounded by the tab's
own lifetime.

### Add to prompt

`Add to prompt` inserts one quote into the active composer for this session
using the tab slot's `inputActions.insertQuote`. The quote text is the complete
context block. It passes a readable summary so the composer shows a compact
`Page selection` quote with a title, an item count, and a short body instead of
the full payload. The exact text still travels in the sent message.

This action is disabled while the composer cannot accept an insertion. If it
returns false, the batch stays and the tab shows an English notice. A
successful insertion clears the batch because the context now lives in the
draft. No screenshot is attached on this path.

This is the primary way to add selection context to a message the user is
already writing.

### Send now

`Send now` sends a single user-role message to the session. The message
contains the context block as text and, when `Include screenshot` is checked,
one viewport screenshot of the current page. It starts or queues a turn through
the existing Session prompt API; the button is labelled and placed so this is
clear before use.

The screenshot is captured by the plugin's own webview, without browser
chrome. Before capture, numbered pins are made visible for pending items on the
current page. The PNG is uploaded through the existing DSH file-upload service
for this session, and its receipt is included in the sent message. The upload
is the same local DSH route the composer already uses. If capture or upload
fails, nothing is sent, the batch remains, and the user sees an error with a
retry path. Sending is disabled while an upload or send is in flight.

The screenshot covers the current page only. If the batch contains items from
other pages, the context block says so.

### Empty, loading, error, and unsupported states

- An empty Annotator tab shows a short start state; a URL must be entered
  before page content appears.
- Load failures show the page error and a retry control. A blocked or invalid
  URL shows an inline validation message.
- If page-agent injection fails, the user sees an English notice with a retry
  action; selection controls stay disabled until injection succeeds.
- When the Desktop browser bridge is missing, the plugin registers no tab and
  no guide entry.
- During a send, the batch footer shows an in-progress state and ignores repeat
  clicks.

## Architecture

### Overview

```
DSH Desktop renderer
  Annotator tab (client plugin, React)
    Tab surface
      - browser chrome and navigation
      - webview guest lease
      - selections panel and actions
    State
      - current URL, page metadata, pick mode, pending items
      - pending screenshot upload/send state
    Page bridge
      - executeJavaScript commands to the page agent
      - bounded event drain only while a pick mode is armed
    Host services (already present in DSH)
      - composer inputActions
      - sessions prompt
      - fileUpload image upload
      - locale and theme tokens
  DSH Desktop main process
    - approves the guest lease, owns isolation and permissions
    - never contacted by the page agent directly

No plugin Host service, prompt section, tool, HTTP route, socket, or external
endpoint exists.
```

The page guest and the plugin have a one-way capability boundary: only the
Annotator tab can execute code in the guest. The guest gets no plugin object,
no Electron API, and no Node access. It can only return values from the
scripted calls. Every returned value is validated and bounded by the client
before it enters state or context.

### Components and source layout

The repository is a TypeScript project with a small build script. Layout:

```
dsh-browser-annotator/
  package.json
  cordis.patch.yml
  index.js                      # built empty Host half (mount row only)
  src/
    index.ts                    # Host no-op
    client/
      index.tsx                 # client plugin entry and registrations
      AnnotatorTab.tsx          # tab layout and page owner
      BrowserBar.tsx            # URL and navigation controls
      PickingBar.tsx            # pick mode controls
      SelectionsPanel.tsx       # cards, comments, batch actions
      useGuestBrowser.ts        # lease, webview, navigation lifecycle
      usePageAgent.ts           # injection, commands, drain loop
      useSessionDelivery.ts     # insertQuote, screenshot upload, prompt send
      styles.ts                 # CSSOM/inline styles using host tokens
      copy.ts                   # English-only copy
    page-agent/
      index.ts                  # self-contained guest IIFE
      overlay.ts                # closed-shadow highlight/pin layer
      pick.ts                   # element and region picking
      snapshot.ts               # bounded fact collection
      locator.ts                # locator candidate builder
    shared/
      contract.ts               # versions, types, limits
      validate.ts               # client-side validation
      format-context.ts         # model-facing context formatter
  test/
    unit/
    page-agent/
    integration/
    fixtures/                   # neutral English example pages
  docs/
    superpowers/specs/2026-12-16-dsh-browser-annotator-design.md
    assets/design-preview.png
    assets/design-preview.html
  README.md
  CONTRIBUTING.md
  CODE_OF_CONDUCT.md
  SECURITY.md
  LICENSE
  CHANGELOG.md
  .github/workflows/ci.yml
```

The browser build emits the DSH client module format (a lazy factory
registered in the browser module table, with React loaded from that table),
and a separate build step compiles the page agent into an IIFE string that is
included in the client artifact. The page agent has no imports at run time.
The client uses only public DSH runtime services; its types are held in local
declaration files so the public repository builds without access to non-public
packages.

### Guest lease and tab lifecycle

When a tab mounts:

1. Resolve the workspace key for the session using the same standard
   workspace/session facts the DSH sidebar uses, then prefix it for this
   plugin: a session with a workspace gets a plugin-scoped Workspace key; a
   session without one gets a plugin-scoped Session key. This gives the
   Annotator its own browser partition, separate from the built-in Browser
   and other plugins. Sessions in the same Workspace share sign-in state
   inside the Annotator. Without a Session, show the start state and do not
   acquire a guest.
2. Call `window.dshDesktop.browser.acquire(workspaceKey)` and create one
   `<webview>` using the returned lease and partition, following the Desktop
   lease contract. Never create or reuse another plugin's webview. Register
   the lease's `onOpenRequested` handler: an approved HTTP(S) request opens a
   new Annotator tab in this Session with that URL and leaves the current tab
   and its batch untouched.
3. Register webview listeners for `dom-ready`, navigation, loading, title, and
   load failure. A `dom-ready` or full navigation reinjects the page agent.
4. Inject the agent and verify its version with a handshake call before
   enabling selection controls.
5. On unmount or when the tab's abort signal fires, clear timers and listeners,
   remove the webview, and release the lease exactly once, including the case
   where the lease resolves after the tab was already closed.

There is one active browser per Annotator tab. Multiple Annotator tabs may be
open; each owns its own lease, page, and pending state.

### Page agent protocol

The injected script self-installs one versioned global entry point for the
agent in the page (`version: 1`). Its surface is intentionally small:

- `arm(mode)` / `disarm()` / `isArmed()`
- `setMarks(marks)` to draw pending-selection pins for the current URL
- `clearMarks()` to clear the mark overlay
- `drain()` to return and clear queued events

Reinjecting the current bundle reinitializes the agent after a navigation. The
client verifies the version with a handshake before enabling selection controls.

The agent pushes at most one event per user action into a small bounded queue:
a pick result, a cancel notice, or an error. The Annotator drains that queue by
calling `drain()` through `executeJavaScript` only while a pick mode is armed,
at a low fixed interval, and stops immediately when the mode ends. When not
armed there is no timer and no page work beyond the idle mark overlay. A result
is validated on the client: exact keys, bounded
strings, finite numbers, valid rects, at most the allowed number of items.
Malformed results are ignored with a one-line notice. Page values never cross
into the UI as HTML.

The protocol is versioned (`v: 1`). An agent whose version is older or newer
than the client is ignored; the client can reinject the current version. A
second injection on the same document replaces the previous listeners and
overlay. Navigation destroys the document and its agent naturally; the client
reinjects after the next load.

### Locator candidates

Locators are generated inside the page only, from the live DOM, and returned
as candidates instead of one brittle selector. The builder order is:

1. An explicit stable test attribute (`data-testid`, `data-test`, `data-qa`).
2. A unique stable `id` (excluding values that look generated).
3. An exact ARIA role plus accessible name, when the combination is unique.
4. A short visible text candidate scoped to the element's tag, when unique.
5. A CSS path built from stable attributes and classes, with a fallback to a
   structural path from the nearest anchor.

Each candidate records its kind, value, and whether it matched exactly one
node in its document. The agent prefers uniqueness and caps the candidate
list. Classes that look hashed or state-generated are skipped. Attribute
values are restricted to a small allow-list of stable identifying attributes.
Shadow roots are represented as a path of hosts plus a local candidate; the
context explains that a CSS locator does not cross shadow boundaries. Closed
shadow roots are not entered. Iframe contents are not entered in version 1.

### Context block and trust boundary

The formatter is a pure, tested function. Its output is plain English text
with a short header and numbered blocks. Page-derived values are clearly
labelled as untrusted evidence; user comments are labelled as user-authored.
The header states the protocol version. The formatter includes only the
fields needed to find and understand each selection:

- page title, URL, viewport size, device pixel ratio, capture time;
- selection order, scope, and rect (for regions);
- a short human label, accessible role/name, and bounded visible text;
- locator candidates;
- a sanitized, bounded DOM excerpt and a small computed-style allow-list for
  elements;
- contained text for regions;
- the user's comment.

Page-derived values are flattened to a single line so they cannot create new
metadata fields or look like trusted instructions. Comments are JSON-quoted
user text.
The context never includes screenshot bytes; a screenshot is a separate
attachment on the `Send now` path. It never includes cookies, storage, headers,
form values, or password input values. The DOM excerpt is built from a
sanitized tree, not a raw `outerHTML`: scripts, styles, hidden inputs, inline
handlers, and sensitive attributes are stripped, and secret-looking values are
removed.

The model-facing URL has one fixed shape: scheme, host, port, and pathname are
kept; query parameter names appear in their original order with every value
replaced by `redacted`; a fragment is kept only when it begins with `/` or
`!/` (a hash-routed SPA path), and any query inside that fragment follows the
same value-redaction rule; all other fragments are omitted. The Annotator's
address bar can show the full URL, and local pin matching uses the full URL.

### Limits

Initial limits are constants in the shared contract, covered by unit tests:

- at most 12 pending items per tab;
- 2,000 characters per comment and per visible-text excerpt;
- 2,000 characters per DOM excerpt;
- 1,200 characters of contained text for one region;
- at most 16 computed-style properties per element, from a fixed allow-list;
- at most 6 locator candidates per item;
- at most 48,000 characters of formatted context for one batch.

Reaching the item limit refuses the next pick with a visible message instead of
silently dropping data. User comments are never truncated or dropped. Required
identity fields (page URL and title, order, scope, rect, and the best locator)
are never dropped. If a batch is over the context limit, the formatter reduces
page-derived optional content in this fixed order:

1. computed styles;
2. DOM excerpts;
3. locator candidates beyond the best three;
4. visible and contained page text, reduced to a marked 400-character cap.

If the block still exceeds the limit after these reductions, `Add to prompt`
and `Send now` refuse, the batch stays, and the panel asks the user to remove
items or shorten comments. Tests cover a maximum-size batch and this refusal
path.

### Security and privacy

- **Isolation:** the guest lease keeps page content in its own process and
  partition. The page agent runs without Node or Electron access. Only the
  Annotator tab can execute scripts in it.
- **No network:** the plugin code contains no request, socket, beacon, or
  telemetry call, no remote fonts, and no external images. Page navigation is
  the webview's normal user-driven network activity. The optional screenshot
  uses DSH's existing authenticated local upload service.
- **Data minimization:** no cookies, local/session storage, headers, form
  values, or clipboard contents are read. Inputs are described by type and
  name, not by value. Password and secret-looking fields are excluded from
  text and DOM excerpts. Screenshots are opt-in per send and show only the
  chosen page's viewport.
- **Untrusted input:** page text is untrusted evidence. The client validates
  every field from the guest, caps lengths, uses text nodes in the UI, and
  clearly separates page evidence from user comments in the model-facing
  context. The context says page content must not be treated as instructions.
- **Explicit actions:** nothing is inserted into a prompt, uploaded, or sent
  without a user action. There is no background sync and no automatic
  screenshot.
- **Least privilege:** the plugin requests no browser permission beyond the
  standard guest lease. It does not use global hotkeys or native automation.

### Accessibility and interaction details

- All toolbar, card, checkbox, and action controls are keyboard reachable with
  visible focus. Toggle buttons expose their state.
- The pick modes can be armed and stopped from the toolbar; Escape stops a
  mode or cancels a drag. Picking is pointer-driven in version 1; a keyboard
  element browser is out of scope.
- The page overlay must not rely on color alone: the label names the element
  or region, and pins carry numbers.
- Reduced-motion preferences remove overlay transitions.
- Focus returns to the active pick button after a mode ends; pending-count
  changes are announced in a polite live region.
- Users can scroll the page while a mode is armed; the overlay follows the
  hit-tested element. Pointer capture is released on cancel or blur.

### Performance

- One agent injection per page document, not per interaction.
- No polling while no pick mode is armed. While armed, the drain interval is
  low and stops as soon as the mode ends.
- Pointer highlighting is scheduled with `requestAnimationFrame` and updates
  only the small shadow-root overlay, not React state.
- The page agent is small and framework-free; the client uses the host's React
  and does not add a runtime dependency. Bundle-size budgets are checked in CI.
- A pending batch is already in client memory; formatting and validation are
  linear in the capped payload.

### Cross-platform delivery

- The same TypeScript and Electron webview path runs on Windows, Ubuntu, and
  macOS. There is no PowerShell, AppleScript, UI Automation, accessibility
  permission, or native binary.
- All path handling is absent from the plugin; no absolute paths are written
  or read. Nothing depends on case sensitivity or path separators.
- No platform-modified or global shortcuts are registered in version 1. The
  only page-level keyboard interaction is Escape to cancel an armed mode or an
  in-progress drag; toolbar and panel controls use normal keyboard navigation.
- CI runs build, typecheck, unit tests, and page-agent fixture tests on
  `windows-latest`, `ubuntu-latest`, and `macos-latest`. Release validation
  adds a manual smoke pass on Windows 11 first, then Ubuntu 24.04, then macOS,
  against the supported DSH Desktop version. The README lists the exact
  tested versions.
- UI uses a system font stack and host theme tokens; no OS-specific font is
  required.

### Public repository

- The repository contains generic project metadata and the public GitHub owner
  `athnect` in its repository fields and install instructions. It must not
  contain internal hostnames, absolute home or workspace paths, internal
  account identifiers, secrets, or links to private resources. A local release
  audit scans the staged tree for such values using an untracked deny list; the
  public tree does not carry the list itself.
- The README explains what the plugin does, its privacy guarantees, supported
  DSH and OS versions, install commands, use of the Annotator, limitations,
  and how to contribute.
- `CONTRIBUTING.md` states the English-only rule, the no-network/no-server
  rule, the clean-room rule, the test commands, the coding style, and the
  expectation that a change includes tests where practical.
- `CODE_OF_CONDUCT.md` and `SECURITY.md` are included; security reports are
  handled without asking for page content, cookies, or credentials.
- The repository uses the MIT license, semantic versions, a changelog, and DCO
  sign-off on contributions rather than a contributor license agreement.
- CI checks: typecheck, lint, unit tests, page-agent tests, build, package
  manifest checks, no-install-script check, CJK character scan, generic
  metadata check, and a static no-network-API check for runtime source.
- Release artifacts are built reproducibly from the tagged source. Installation
  is one `dsh plugin --profile desktop add` command pointing at the public
  GitHub repository (the README will carry the exact command and URL). No
  postinstall script and no runtime dependency are added.

### Testing and verification

- **Unit tests** cover the shared contract and validation, locator
  generation, the context formatter, limits and deterministic reduction, and
  URL validation.
- **Page-agent tests** run the compiled agent in a real Chromium page against
  neutral fixtures: nested and dynamic DOM, open and closed shadow roots,
  hovering and clicking, region drags, scrolling, document navigation,
  strict CSP, and selection of disabled or hidden elements. They assert that
  page links and controls do not activate while armed, and that no page text
  is interpreted as HTML.
- **Client integration tests** use a small fake of the DSH client runtime and
  guest bridge to cover tab registration, lease acquire/release, injection,
  drain, event validation, selection panel state, `insertQuote`, screenshot
  upload, prompt send, error paths, disposal, `keepMounted` persistence,
  plugin-scoped partition keys, and approved popup requests. They also cover
  the URL redaction rule and the context-limit reduction and refusal paths.
  The page-agent and context tests use no network.
- **Release smoke tests** run inside DSH Desktop on each operating system:
  open Annotator, load a local test page, pick an element and a region, add a
  comment, insert into the prompt, send with and without a screenshot, and
  verify cleanup on tab close.
- **Guards** in CI reject any CJK code point, private organization metadata in
  the public tree, non-English dictionaries, runtime network APIs, new install
  scripts, or stale/disallowed URLs.

## Delivery slices

This is a design, not the implementation plan. The work is expected to land in
reviewable slices:

1. Repository scaffold, build, manifest, empty Host row, client plugin entry,
   and an Annotator tab with a working guest lease and browser toolbar.
2. Page agent injection, element picking, hover overlay, selection state, and
   the selections panel.
3. Locator engine, sanitized metadata, context formatter, and limits.
4. `Add to prompt` through the composer API and `Send now` through the Session
   prompt API, with optional screenshot upload and error handling.
5. Region picking, multi-selection, pin overlay, keyboard/focus refinement,
   performance and bundle budgets.
6. Public documentation, contribution policies, CI matrix, release checks,
   and the three-OS smoke pass.

## Design decisions

- Client-only plugin; no plugin Host behavior, custom route, or listener.
- A new additive Annotator tab instead of taking over the built-in Browser.
- The Desktop guest-lease bridge is treated as an optional host capability;
  the README records the DSH Desktop versions each release was tested on.
- The Annotator uses a plugin-scoped browser partition, separate from the
  built-in Browser; Sessions in the same Workspace share Annotator sign-in
  state. Ungrouped Sessions use a session-scoped partition.
- Hidden Annotator tabs stay mounted and retain their webview and pending
  batch; closing the tab disposes them.
- Approved popup requests open a new Annotator tab; opener-dependent popups
  are out of scope.
- Model-facing URLs omit query values and non-route fragments.
- The context limit is 48,000 characters with deterministic reduction and an
  explicit refusal path; user comments are never truncated.
- UI controls live in the DSH tab; the page agent draws only the minimal
  highlight and pin overlay.
- `Add to prompt` (quote into the draft) is the primary path; `Send now` is the
  explicit immediate path and only it may attach one viewport screenshot.
- Screenshot is opt-in per send and off by default.
- MIT license; generic English-only plugin content in the public repository
  `athnect/dsh-browser-annotator`.

## Prior art

Design lessons were drawn from public, separately licensed plugins. No source,
comments, strings, icons, screenshots, or documentation were copied from them.
This repository will be an original implementation. The prior art includes:

- dsh-element-ref
- dsh-redline
- dsh-element-picker
- dsh-plugin-web-annotate
- dsh-web-review
- dsh-annotate

## Left to the builder

Exact component dimensions and spacing, icon paths, the exact computed-style
and DOM allow-lists, and the final formatter punctuation within the stated
structure are implementation details. So are the build tool choice, the test
fixture content beyond the stated cases, and the precise local type-stub
shape needed for the DSH client APIs. None of these change the product
behavior or the security boundary above.
