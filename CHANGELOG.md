# Changelog

All notable changes to Browser Annotator are recorded here. The project follows semantic versioning.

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
