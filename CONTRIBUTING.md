# Contributing to Browser Annotator

Thanks for considering a contribution. Browser Annotator is an MIT-licensed, local-only plugin for DeepSeek Harness (DSH) Desktop.

## Ground rules

1. **English only.** All source, comments, documentation, tests, and commit messages must be English. The repository guard rejects CJK code points.
2. **No network, no server.** Plugin code must not add a server, proxy, listener, custom Host route, subprocess, telemetry, update check, remote font, CDN asset, or runtime network API. The only allowed network behavior is the page's own activity inside DSH's browser guest and DSH's existing attachment upload when the user explicitly sends a screenshot.
3. **No runtime dependencies or install scripts.** Build-time dev dependencies live in `devDependencies`. Do not add runtime `dependencies`, `preinstall`, `install`, `postinstall`, `prepare`, or equivalent install-time execution.
4. **Clean-room work.** Do not copy source, comments, strings, icons, screenshots, or documentation from another plugin. Prior art can inform API behavior, but the implementation must be original and properly licensed.
5. **Public, generic content.** Do not add private organization details, internal hostnames, absolute home or workspace paths, account identifiers, secrets, or links to private resources. Use reserved names such as `example.com` or `.test` in fixtures. The only organization reference in the public repository is its own GitHub owner and URL.
6. **DCO sign-off.** Every commit must include a `Signed-off-by:` trailer, for example `git commit -s`. No contributor license agreement is required.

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
- Keep the page agent self-contained and framework-free. It must not import Node modules or make network requests.
- Keep visible UI text in `src/client/copy.ts`. Use DSH aliases such as `--dsw-alias-label-primary` and `--dsw-alias-bg-layer-1` rather than hard-coded theme colors.
- Keep user-visible behavior accessible: labeled controls, keyboard-reachable buttons, visible focus, and a polite live region for the selection count.
- If you change the package manifest, update the design or changelog when the change affects the public contract.

## Testing expectations

- New URL, validation, formatting, selection-state, delivery, or guard behavior needs unit coverage.
- New `AnnotatorTab` or selection-panel behavior needs component coverage in `tests/client/` using the fake DSH runtime and guest bridge.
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
