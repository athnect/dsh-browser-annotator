export type AddressFailure = 'empty' | 'invalid' | 'scheme' | 'credentials' | 'app-origin'

export type AddressResult = { ok: true; url: string } | { ok: false; reason: AddressFailure }

const BARE_HOST_PORT = /^(?:[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+|localhost|\[[0-9A-Fa-f:]+\]):\d+(?:[/?#]|$)/
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/
const HTTPS_PREFIX = ['https', '://'].join('')

function appOriginPrefix(appOrigin: string): string {
  return appOrigin.trim().replace(/\/+$/, '').toLowerCase()
}

function matchesAppOrigin(value: string, appOrigin: string): boolean {
  const prefix = appOriginPrefix(appOrigin)
  if (prefix === '') return false
  const lower = value.trim().toLowerCase()
  return lower === prefix || lower.startsWith(`${prefix}/`) || lower.startsWith(`${prefix}?`) || lower.startsWith(`${prefix}#`)
}

function isHttpOrigin(url: URL, appOrigin: string): boolean {
  try {
    const app = new URL(appOrigin)
    if (app.origin === 'null') return false
    return app.origin === url.origin
  } catch {
    return false
  }
}

export function parseBrowserAddress(value: string, appOrigin: string): AddressResult {
  const input = value.trim()
  if (input === '') return { ok: false, reason: 'empty' }
  if (matchesAppOrigin(input, appOrigin)) return { ok: false, reason: 'app-origin' }
  if (input.startsWith('//')) return { ok: false, reason: 'invalid' }

  let candidate = input
  if (BARE_HOST_PORT.test(input)) {
    candidate = `${HTTPS_PREFIX}${input}`
  } else if (!SCHEME.test(input)) {
    candidate = `${HTTPS_PREFIX}${input}`
  }

  let url: URL
  try {
    url = new URL(candidate)
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, reason: 'scheme' }
  if (url.username !== '' || url.password !== '') return { ok: false, reason: 'credentials' }
  if (url.hostname === '') return { ok: false, reason: 'invalid' }
  if (isHttpOrigin(url, appOrigin)) return { ok: false, reason: 'app-origin' }
  return { ok: true, url: url.href }
}
