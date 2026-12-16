# Changelog

All notable changes to Browser Annotator are recorded here. The project follows semantic versioning.

## [0.1.0] - 2026-12-16

### Added

- A plugin-owned **Annotator** right-sidebar tab type for DSH Desktop, registered without taking over the built-in Browser.
- A local browser surface backed by the DSH Desktop guest-lease bridge, with Back, Forward, Reload, URL validation, and approved popup handling.
- A page agent for element and region picking, click suppression, Escape cancellation, hover highlighting, numbered pins, and document-anchored marks.
- Structured selection context: redacted URLs, stable locator candidates, sanitized DOM excerpts, computed-style allow-list, accessible names, bounded visible text, and bounded region text.
- A selection batch with up to 12 items, per-item comments, a polite live count, and the shared 48,000-character context limit with deterministic reduction and refusal.
- **Add to prompt** through DSH's existing composer quote action and **Send now** through DSH's existing session prompt API.
- Opt-in viewport screenshot on **Send now**, uploaded through DSH's existing image upload service.
- English-only copy, an MIT license, unit tests, Playwright page-agent tests, repository guards, and a three-OS CI workflow.
- Public design documentation and preview assets under `docs/`.

### Security

- No plugin server, listener, proxy, custom Host route, runtime dependency, install script, telemetry, update check, or runtime network API.
- Page content is treated as untrusted evidence; form values and passwords are excluded from excerpts and context.
