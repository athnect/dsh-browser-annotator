import { describe, expect, it } from 'vitest'
import { normalizeHttpUrl, redactUrlForContext } from '../../src/shared/url'

describe('normalizeHttpUrl', () => {
  it('accepts http and https URLs and trims whitespace', () => {
    expect(normalizeHttpUrl('  https://shop.example/checkout  ')).toEqual({
      ok: true,
      url: 'https://shop.example/checkout',
    })
    expect(normalizeHttpUrl('http://shop.example:8080/path')).toEqual({
      ok: true,
      url: 'http://shop.example:8080/path',
    })
  })

  it('rejects empty, malformed, and non-http URLs', () => {
    expect(normalizeHttpUrl('   ')).toEqual({ ok: false, reason: 'empty' })
    expect(normalizeHttpUrl('/checkout')).toEqual({ ok: false, reason: 'invalid' })
    expect(normalizeHttpUrl('not a url')).toEqual({ ok: false, reason: 'invalid' })
    for (const value of ['javascript:alert(1)', 'file:///tmp/x', 'data:text/html,hi', 'ftp://example.com/x']) {
      expect(normalizeHttpUrl(value)).toEqual({ ok: false, reason: 'protocol' })
    }
  })

  it('rejects URLs that carry credentials', () => {
    expect(normalizeHttpUrl('https://user:pass@shop.example/checkout')).toEqual({
      ok: false,
      reason: 'credentials',
    })
  })
})

describe('redactUrlForContext', () => {
  it('replaces query values and hash-route query values', () => {
    expect(
      redactUrlForContext('https://shop.example/checkout?user=alice&token=secret#/orders?tab=open'),
    ).toBe('https://shop.example/checkout?user=redacted&token=redacted#/orders?tab=redacted')
  })

  it('drops fragments that are not hash routes', () => {
    expect(redactUrlForContext('https://shop.example/docs#install')).toBe('https://shop.example/docs')
  })

  it('keeps hash routes and redacts query values inside them', () => {
    expect(redactUrlForContext('https://shop.example/docs#/guide?tab=intro&ref=mail')).toBe(
      'https://shop.example/docs#/guide?tab=redacted&ref=redacted',
    )
    expect(redactUrlForContext('https://shop.example/app#!/orders?status=open')).toBe(
      'https://shop.example/app#!/orders?status=redacted',
    )
  })

  it('preserves duplicate query parameter names in order', () => {
    expect(redactUrlForContext('https://shop.example/search?tag=a&tag=b')).toBe(
      'https://shop.example/search?tag=redacted&tag=redacted',
    )
  })

  it('strips credentials defensively and labels invalid input', () => {
    expect(redactUrlForContext('https://user:pass@shop.example/path?x=1')).toBe(
      'https://shop.example/path?x=redacted',
    )
    expect(redactUrlForContext('/relative')).toBe('[invalid URL]')
  })
})
