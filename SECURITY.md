# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

Browser Annotator targets DSH Desktop 0.3.x and requires the Desktop guest-lease browser bridge at protocol version `1`.

## Reporting a vulnerability

Report security issues privately through GitHub Security Advisories for [athnect/dsh-browser-annotator](https://github.com/athnect/dsh-browser-annotator/security/advisories). Do not open a public issue for a security problem.

Please include:

- the affected version and commit;
- the DSH Desktop version and operating system;
- clear reproduction steps and the observed impact;
- any relevant error output.

Do not include page content, cookies, credentials, access tokens, or other secrets. None of those are needed to evaluate a report, and the project will not ask for them.

## Scope

Browser Annotator is a local-only DSH Desktop plugin. It has no server, listener, proxy, custom Host route, runtime network API, telemetry, or update check.

Relevant security properties:

- plugin code makes no plugin-originated network requests;
- page content is treated as untrusted evidence and is never rendered as HTML in the DSH UI;
- the plugin does not read cookies, storage, headers, credentials, or form values;
- screenshots are opt-in, captured only from the plugin's own webview on **Send now**, and uploaded through DSH's existing attachment upload;
- model-facing URLs replace query values and non-route fragments with redacted forms;
- the page agent runs only in a webview opened by an Annotator tab;
- the plugin depends on a DSH Desktop browser capability that is not documented as a public plugin API; users should keep DSH Desktop current and report bridge-related issues with the DSH version included.

Out of scope for this repository: vulnerabilities in DSH Desktop itself, in a page the user chooses to open, or in third-party dependencies of the user's DSH profile. Report those to the relevant vendor or DSH maintainers.

## Disclosure

Maintainers will acknowledge a report through GitHub Security Advisories, investigate it, and coordinate a fix and disclosure there. Please allow time for a fix before public disclosure.
