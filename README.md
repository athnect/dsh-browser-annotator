# Browser Annotator for DeepSeek Harness Desktop

Browser Annotator is a local-only plugin for DeepSeek Harness (DSH) Desktop. It opens a web page in the right sidebar, lets you pick an element or drag a region, and adds structured context from that page to the conversation you are already having.

Browser Annotator is a community plugin. It is not an official DeepSeek product.

![Browser Annotator design preview](docs/assets/design-preview.png)

## What it does

- Adds an **Annotator** tab type to the right sidebar without replacing the built-in Browser.
- Opens HTTP and HTTPS pages in a Desktop browser guest owned by the plugin.
- Lets you pick an element, or drag a region, with an in-page highlight and numbered pins.
- Collects stable locator candidates, a bounded sanitized DOM excerpt, a fixed set of computed styles, visible text, and contained region text.
- Keeps a batch of up to 12 selections with an optional comment for each.
- Adds the batch to the composer as a quote text summary, or sends it as a message through DSH's existing session prompt API.
- Optionally attaches one viewport screenshot of the current page on the **Send now** path. The screenshot option is off by default.

The plugin's own code makes no network requests. Any network activity comes from the page you open in DSH's browser guest, and from DSH's existing attachment upload when you choose to send a screenshot.

## Requirements

- DSH Desktop 0.3.x. The plugin requires the Desktop browser guest-lease bridge to report protocol version `1`.
- Windows, Ubuntu, or macOS. CI runs the automated suite on all three; Windows is the first manual smoke target, followed by Ubuntu and macOS.
- The plugin is installed from GitHub. No npm package is published for version 1.

When the Desktop browser bridge is not available, the plugin registers no UI.

## Install

From a DSH build with the plugin CLI:

```sh
dsh plugin --profile desktop add github:athnect/dsh-browser-annotator
```

If your DSH build installs plugins through its plugin manager, add the same target to the desktop profile:

```text
github:athnect/dsh-browser-annotator
```

Restart or reload DSH Desktop if the new tab type does not appear immediately. The public repository is [github.com/athnect/dsh-browser-annotator](https://github.com/athnect/dsh-browser-annotator).

## Use

1. Open the right sidebar and choose **Browser Annotator** from the guide.
2. Enter an absolute `http://` or `https://` URL in the address bar and press **Go**.
3. Choose **Pick element** or **Pick region**, then interact with the page. Picking remains active until you stop it, press `Escape`, hide the tab, or navigate.
4. Add a comment to each selection if useful.
5. Choose **Add to prompt** to insert a quote into the composer draft, or **Send now** to send one user message to the current session.
6. Check **Include screenshot** before **Send now** if you want one viewport screenshot of the current page. The screenshot covers only the current page; selections from other pages are text-only in the context.

The tab keeps its page, guest lease, and pending batch while it is hidden or the sidebar is collapsed. A hidden tab stops any armed pick mode. Closing the tab releases the lease and discards the batch.

## Privacy and trust boundary

- **Local-only plugin code.** There is no plugin server, proxy, listener, custom Host route, subprocess, telemetry, update check, remote font, CDN asset, or runtime dependency.
- **No extra network APIs.** The plugin does not call `fetch`, XHR, WebSocket, EventSource, beacons, or remote URLs. The page's own network activity happens inside DSH's browser guest.
- **No hidden content reads.** The plugin does not read cookies, storage, headers, credentials, or form values. Hidden, `aria-hidden`, `inert`, and CSS-hidden subtrees are skipped; password and form input values are excluded; secret-looking tokens and assignments are redacted from page text and excerpts.
- **Untrusted page content.** Page details are labeled as untrusted evidence, and page-derived values are flattened so they cannot create new metadata fields. User comments are JSON-quoted as user text.
- **Model-facing URLs are redacted.** Scheme, host, port, and path are kept. Query values become `redacted`; hash-route fragments are kept with the same query rule; other fragments are omitted.
- **Opt-in screenshot.** A screenshot is captured only when you check **Include screenshot** and choose **Send now**, and it is uploaded through DSH's existing attachment upload for that session.

Selections are not sent until you choose **Add to prompt** or **Send now**.

## Context limits

- At most 12 pending selections.
- Up to 2,000 characters per comment, visible-text excerpt, or DOM excerpt.
- Up to 1,200 characters of region text.
- At most 16 computed-style properties from a fixed allow-list.
- At most 6 locator candidates per element.
- At most 48,000 characters of total context.

If a batch is too long, the formatter first drops computed styles, then DOM excerpts, then locator candidates beyond the best three, then reduces page text to a marked 400-character cap. Comments and required identity fields are never truncated. If the batch is still too long, the plugin refuses to add or send it and tells you.

## Limitations

- HTTP and HTTPS pages only.
- Iframe contents are not entered; an iframe element itself can be selected.
- Closed shadow roots are not entered; their host is selected instead. Open shadow roots are supported.
- Popups that require the opener are out of scope. Approved popup requests open a new Annotator tab.
- No live CSS editor, drawing tool, accessibility audit, bug recorder, or source-code edit flow.
- No cross-page screenshot. The optional screenshot is always the viewport of the current page.
- No source-map or framework-component hints in version 1.
- The plugin depends on an undocumented DSH Desktop capability, the guest-lease browser bridge used by the built-in Browser. It gates on protocol version `1` and is verified against DSH Desktop 0.3.0-rc.2; see the changelog for the release verification record.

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

The build produces `lib/index.js`, `lib/client.js`, and `dist/page-agent.js`. Those artifacts are committed so installation from GitHub does not need a build step or install script.

The architecture is a client-only plugin with an empty Host mount row. The client registers the tab and uses existing DSH client services for quotes, session prompt delivery, and attachment upload. The page agent is an IIFE injected with `webview.executeJavaScript`; it has no network access.

The approved design is in [docs/superpowers/specs/2026-12-16-dsh-browser-annotator-design.md](docs/superpowers/specs/2026-12-16-dsh-browser-annotator-design.md), and the implementation plan is in [docs/superpowers/plans/2026-12-16-dsh-browser-annotator.md](docs/superpowers/plans/2026-12-16-dsh-browser-annotator.md).

## Testing and CI

Unit tests cover URL policy, page-event validation, context formatting and reduction, the selection batch, lease lifecycle, delivery, package metadata, and repository guards. React component tests drive `AnnotatorTab` with a fake DSH runtime and guest bridge, covering injection failure and retry, lease disposal, marks sync, selection panel state, quote and send paths, screenshots, popups, and hidden-tab persistence. Playwright tests drive the page agent in Chromium for picking, overlay behavior, click suppression, strict page CSP, shadow roots, frame shielding, hidden-content exclusion, secret redaction, form-data exclusion, locator candidates, region text, and marks.

CI runs `npm run check` on Windows, Ubuntu, and macOS, including a build-drift check that fails when committed `lib/` or `dist/` artifacts do not match a fresh build. The 0.1.0 verification record, including the exact DSH Desktop version, CI run, and current manual UI smoke status, is in [CHANGELOG.md](CHANGELOG.md).

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) for development rules and the DCO requirement, and [SECURITY.md](SECURITY.md) for report handling. Do not include page content, cookies, credentials, or tokens in a report.

## License

MIT. See [LICENSE](LICENSE).
