# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.3.x | Yes |
| 0.2.x | Yes |
| 0.1.x | No |

Browser Annotator targets DSH Desktop 0.3.x and requires the Desktop guest-lease browser bridge at protocol version `1`. Version 0.3 adds the floating feedback overlay and visual annotations; version 0.2 added the Host row, local same-origin bridge, and agent browser tools; 0.1 was client-only and is superseded.

## Reporting a vulnerability

Report security issues privately through GitHub Security Advisories for [athnect/dsh-browser-annotator](https://github.com/athnect/dsh-browser-annotator/security/advisories). Do not open a public issue for a security problem.

Please include:

- the affected version and commit;
- the DSH Desktop version and operating system;
- clear reproduction steps and the observed impact;
- any relevant error output.

Do not include page content, cookies, credentials, access tokens, or other secrets. None of those are needed to evaluate a report, and the project will not ask for them.

## Scope

Browser Annotator is a local DSH Desktop plugin. It has no external server, external listener, proxy, telemetry, update check, remote asset, native helper, runtime dependency, or install script.

Its network surface is a same-origin bridge plus a recording preview route registered on DSH's existing Host web server:

- `GET /dsh-browser-annotator/bridge/events` — server-sent events carrying browser commands and cancellations to the connected DSH window.
- `POST /dsh-browser-annotator/bridge/reply` — bounded JSON replies from that window.
- `GET /dsh-browser-annotator/recording` — streamed `video/webm` bytes for one clicked `browser-recording*.webm` file card; accepts only a validated recording attachment reference.

All routes use DSH's default route authentication and request-trust fence and are never registered with authentication disabled. No CORS headers are sent. The `Origin` header is checked when present against the Host origin or `dsh-app://app`; DSH Desktop forwards relative application requests to the Host under the authenticated session and strips `Origin`. No `Referer` check is used. Reply bodies are capped at 1 MiB, pending bridge commands at 8, and command/result schemas are validated strictly.

Relevant security properties:

- **No external network.** The Web Client bridge uses `fetch` and `EventSource` only for its two relative bridge routes, and the in-chat recording preview uses `fetch` only for the relative recording route. The Host bridge does not fetch outbound. Page network activity happens inside DSH's browser guest. Screenshots use DSH's existing image upload and recordings use DSH's authenticated generic session file upload, both only after the user chooses **Send**.
- **No arbitrary page scripting tool.** Agent tools target snapshot refs (`e1`, `e2`, ...) and viewport rectangles. There is no CSS selector, JavaScript evaluation, cookie, storage, header, credential, download, file chooser, or form-value tool.
- **Bounded page exposure.** Snapshots enumerate only visible semantic/interactive candidates and open shadow roots. Hidden, `aria-hidden`, `inert`, CSS-hidden, zero-area, overlay-host, password, file, and hidden input elements are excluded. Names, text, titles, URLs, and excerpts are redacted and bounded. Password and file inputs are never issued a ref.
- **Untrusted page content.** Page-derived tool output is labeled as untrusted evidence, and page values are bounded by the snapshot and annotation limits. User comments are JSON-quoted as user text. The plugin does not render page content as HTML in the DSH UI.
- **Bridge validation.** Commands, replies, tool arguments, tool results, and agent run results pass strict schemas. Invalid, oversized, unknown, duplicate, or cross-origin traffic is rejected. The bridge is in-memory only and is not exposed to page scripts.
- **Guest isolation.** Page scripts run in the sandboxed DSH browser guest; DSH blocks navigation to the application origin, so page content cannot reach the bridge or Host routes. Agent commands target a snapshot ref; click/type fallbacks run in that guest.
- **Page content is not read wholesale.** Cookies, storage, headers, credentials, and form values are not read. Secret-looking tokens and assignments are redacted from page text, titles, roles, URLs, and excerpts. Model-facing URLs in snapshot, annotation, and other non-navigation context replace query values and non-route fragments with redacted forms; `browser_navigate` returns the observed page URL after navigation so the agent can see where it landed.
- **Screenshots and recordings are user-only.** A screenshot is captured from the plugin's own webview when the user presses the camera button or chooses **Send** with a pointer selection or drawn mark. A short recording is captured from repeated page-viewport `capturePage()` frames only after the user presses the video button; the recording has no microphone audio and no desktop/window capture. Both stay local until the user chooses **Send**, then upload through DSH's existing attachment services for that session. Prompt-only sends without staged media are text-only. Agent tools cannot capture screenshots or recordings, set the prompt, clear drawn marks or media, or send messages.
- **Bounded recording surface.** Recording is capped at 30 seconds, 4 fps, a 1280px-wide canvas, and a 1.5 Mbps target bitrate; the WebM is a Blob in renderer memory until **Send**, and is cancelled by closing the overlay, hiding the tab, a main-frame load failure, a guest crash, or an agent command. Navigation during a recording does not cancel it: the clip continues across the page load while page-scoped marks are cleared. It never includes host chat, the DSH window, other applications, or system audio.
- **Bounded recording preview.** The preview route is GET-only, same-origin authenticated, and accepts only `name` matching `browser-recording.webm` or `browser-recording-<suffix>.webm`, a `sha256:<64 lowercase hex>` attachment id, and a byte count up to 64 MiB. It delegates reads to DSH's attachment store, which verifies the byte length and digest; it accepts no file path, directory, or arbitrary attachment id. Bytes stream as `video/webm` with `nosniff`, an inline filename from the validated name, and no CORS headers. The client fetches into a Blob URL, renders a modal `<video>` with native controls, probes the MediaRecorder clip's missing duration once, and revokes the Blob URL on close.
- **Tool actions are visible and policy-bound.** Agent commands reveal and focus the target Browser tab before acting; they do not silently operate on a background session. No plugin-level approval gate is added; mutating tools are ordinary tools under DSH's composed approval policy. A permissive policy such as approval `never` runs them without per-call prompts. No tool bypasses DSH authorization or guest policy.
- **Bounded saved state.** Address/title checkpoints and the title store are not credentials; checkpoints live in `localStorage` under a per-session/tab key, contain only a URL and title, and are removed when the tab is confirmed gone from the sidebar inventory.

Out of scope for this repository: vulnerabilities in DSH Desktop itself, in a page the user chooses to open, in DSH's own plugin runtime or approval configuration, or in third-party dependencies of the user's DSH profile. Report those to the relevant vendor or DSH maintainers.

## Disclosure

Maintainers will acknowledge a report through GitHub Security Advisories, investigate it, and coordinate a fix and disclosure there. Please allow time for a fix before public disclosure.
