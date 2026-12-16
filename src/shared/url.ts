export type UrlCheck =
  | { ok: true; url: string }
  | { ok: false; reason: 'empty' | 'invalid' | 'protocol' | 'credentials' }

function redactParams(params: URLSearchParams): string {
  const parts: string[] = []
  for (const [name] of params) {
    parts.push(`${encodeURIComponent(name)}=redacted`)
  }
  return parts.join('&')
}

function redactedFragment(hash: string): string {
  if (!hash.startsWith('#/') && !hash.startsWith('#!/')) return ''
  const raw = hash.slice(1)
  const question = raw.indexOf('?')
  if (question === -1) return `#${raw}`
  const route = raw.slice(0, question)
  const query = redactParams(new URLSearchParams(raw.slice(question + 1)))
  return query === '' ? `#${route}` : `#${route}?${query}`
}

export function normalizeHttpUrl(input: string): UrlCheck {
  const trimmed = input.trim()
  if (trimmed === '') return { ok: false, reason: 'empty' }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, reason: 'invalid' }
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'protocol' }
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, reason: 'credentials' }
  }
  return { ok: true, url: parsed.href }
}

export function redactUrlForContext(input: string): string {
  let parsed: URL
  try {
    parsed = new URL(input.trim())
  } catch {
    return '[invalid URL]'
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '[invalid URL]'
  }

  parsed.username = ''
  parsed.password = ''

  const query = redactParams(parsed.searchParams)
  const fragment = redactedFragment(parsed.hash)
  return `${parsed.origin}${parsed.pathname}${query === '' ? '' : `?${query}`}${fragment}`
}
