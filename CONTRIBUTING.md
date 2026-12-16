# Contributing to Browser Annotator

Thanks for considering a contribution. Browser Annotator is an MIT-licensed, local-only plugin for DeepSeek Harness (DSH) Desktop.

## Ground rules

1. **English only.** All source, comments, documentation, tests, and commit messages must be English. The repository guard rejects CJK code points.
2. **No external network.** Plugin code must not add an external server, listener, proxy, external fetch, WebSocket, beacon, telemetry, update check, remote font, CDN asset, or remote asset. The only allowed network surface is the local same-origin bridge on DSH's existing Host web server (`src/host/routes.ts` and its relative client transport in `src/client/bridge.ts`), plus the page's own activity in DSH's browser guest and DSH's existing attachment upload when the user explicitly sends a screenshot.
3. **No runtime dependencies or install scripts.** Build-time dev dependencies live in `devDependencies`. Do not add runtime `dependencies`, `preinstall`, `install`, `postinstall`, `prepare`, or equivalent install-time execution.
4. **Clean-room work.** Do not copy source, comments, strings, icons, screenshots, or documentation from another plugin or product. Prior art, including Claude Code's tool-usage patterns, can inform API behavior, but the implementation must be original and properly licensed.
5. **Public, generic content.** Do not add private organization details, internal hostnames, absolute home or workspace paths, account identifiers, secrets, or links to private resources. Use reserved names such as `example.com` or `.test` in fixtures. The only organization reference in the public repository is its own GitHub owner and URL.
6. **DCO sign-off.** Every commit must include a `Signed-off-by:` trailer, for example `git commit -s`. No contributor license agreement is required.

## Guard exception

`scripts/guards-lib.mjs` permits `fetch(` and `EventSource` only in `src/client/bridge.ts` and the generated `lib/client.js` that embeds it. Both routes must resolve from `BRIDGE_ROUTES` in `src/shared/bridge.ts`; no other file may add `fetch`, `EventSource`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, or a remote URL literal. If you add a runtime file that legitimately needs a new permission, update the guard and its tests in the same change and explain why in the pull request.

## Development setup

Requirements: Node.js 24.15 or later and npm.

```sh
npm ci
npx playwright install chromium
npm run check
```

On Linux, install the Playwright browser system dependencies if they are missing:

```sh
npx playwright install-deps chromium
```

## Making a change

- Write a failing test first for behavior changes, then make it pass. Unit tests use Vitest; React component tests use Vitest with jsdom and Testing Library; page-agent tests use Playwright.
- Run `npm run check` before opening a pull request. It runs typecheck, repository guards, a fresh build, unit and React component tests, Playwright tests, and a build-drift check that fails when committed `lib/` or `dist/` files differ from the fresh build.
- Run `npm run build` and commit the updated generated artifacts (`lib/index.js`, `lib/client.js`, `dist/page-agent.js`) with source changes. Do not hand-edit generated files.
- Keep visible UI text in `src/client/copy.ts`. Use DSH aliases such as `--dsw-alias-label-primary` and `--dsw-alias-bg-layer-1` rather than hard-coded theme colors.
- Keep user-visible behavior accessible: labeled controls, keyboard-reachable buttons, visible focus, and polite live regions for status and selection counts.
- Keep Host tool schemas inside the DSH 0.3 supported JSON Schema subset. Raw tool output schemas are validated by DSH; numeric tool bounds are enforced in shared parsers and execution, not with unsupported keywords.
- Keep the page agent self-contained and framework-free. It must not import Node modules or make network requests. The page-event envelope stays v1; bump the agent API version for breaking `run` changes.
- Do not add a plugin-level approval prompt. Mutating tools follow DSH's composed approval policy; document any behavior that depends on a permissive profile.
- If you change the package manifest, update the design, changelog, and verification notes when the change affects the public contract.

## Testing expectations

- New URL and address policy, validation, formatting, selection-state, delivery, checkpoint, title-store, native-input, bridge, or guard behavior needs unit coverage.
- Browser takeover, title, legacy notice, manual annotation, send/quote/screenshot, tool routing, interactive pick, and error-state behavior needs component coverage in `tests/client/` using the fake DSH runtime, guest bridge, and webview.
- New Host bridge, route, tool definition, or DSH schema behavior needs unit coverage in `tests/unit/` and, when behavior depends on DSH itself, a check against the installed DSH runtime.
- New page-agent behavior needs Playwright coverage in Chromium, including failure paths where practical.
- UI changes that depend on DSH Desktop should include a manual smoke test against a supported DSH Desktop version. Record the DSH Desktop version and operating system in `CHANGELOG.md`.
- The test suite must leave no skipped tests or untracked generated files behind.

## Pull requests

- Keep a pull request focused. Explain what changed, why, and how it was tested.
- Include the operating systems and DSH Desktop versions used for manual smoke testing, if any.
- Make sure required checks pass. A reviewer may ask for a test or a spec update when a behavior change is not covered.
- Do not include page content, cookies, credentials, access tokens, or private URLs in issues, pull requests, screenshots, or logs.

## Security reports

Do not open a public issue for a security problem. Follow [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contribution is licensed under the MIT License in this repository.
