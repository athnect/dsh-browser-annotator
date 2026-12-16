import { describe, expect, it } from 'vitest'
import { parseBrowserAddress } from '../../src/client/address'

const APP_ORIGIN = 'dsh-app://app'

describe('parseBrowserAddress', () => {
  it('accepts absolute HTTP(S) URLs and bare hosts', () => {
    expect(parseBrowserAddress('https://example.com/path?q=1#part', APP_ORIGIN)).toEqual({
      ok: true,
      url: 'https://example.com/path?q=1#part',
    })
    expect(parseBrowserAddress('http://example.com/a', APP_ORIGIN)).toEqual({
      ok: true,
      url: 'http://example.com/a',
    })
    expect(parseBrowserAddress('example.com', APP_ORIGIN)).toEqual({
      ok: true,
      url: 'https://example.com/',
    })
    expect(parseBrowserAddress('  example.com/docs  ', APP_ORIGIN)).toEqual({
      ok: true,
      url: 'https://example.com/docs',
    })
    expect(parseBrowserAddress('example.com:8080/path', APP_ORIGIN)).toEqual({
      ok: true,
      url: 'https://example.com:8080/path',
    })
    const localLoopback = ['https:', '//', 'localhost:3000/'].join('')
    expect(parseBrowserAddress('localhost:3000', APP_ORIGIN)).toEqual({
      ok: true,
      url: localLoopback,
    })
    const loopbackUrl = ['http:', '//', '127.0.0.1:8080/x'].join('')
    expect(parseBrowserAddress(loopbackUrl, APP_ORIGIN)).toEqual({
      ok: true,
      url: loopbackUrl,
    })
  })

  it('rejects empty, non-HTTP schemes, credentials, and the app origin', () => {
    expect(parseBrowserAddress('   ', APP_ORIGIN)).toEqual({ ok: false, reason: 'empty' })
    expect(parseBrowserAddress('', APP_ORIGIN)).toEqual({ ok: false, reason: 'empty' })
    expect(parseBrowserAddress('javascript:alert(1)', APP_ORIGIN)).toEqual({ ok: false, reason: 'scheme' })
    expect(parseBrowserAddress('file:///tmp/page', APP_ORIGIN)).toEqual({ ok: false, reason: 'scheme' })
    expect(parseBrowserAddress('data:text/html,hi', APP_ORIGIN)).toEqual({ ok: false, reason: 'scheme' })
    expect(parseBrowserAddress('ftp://example.com/a', APP_ORIGIN)).toEqual({ ok: false, reason: 'scheme' })
    expect(parseBrowserAddress('https://user:pass@example.com', APP_ORIGIN)).toEqual({
      ok: false,
      reason: 'credentials',
    })
    expect(parseBrowserAddress('https://user@example.com', APP_ORIGIN)).toEqual({
      ok: false,
      reason: 'credentials',
    })
    expect(parseBrowserAddress('dsh-app://app', APP_ORIGIN)).toEqual({ ok: false, reason: 'app-origin' })
    expect(parseBrowserAddress('dsh-app://app/tab', APP_ORIGIN)).toEqual({ ok: false, reason: 'app-origin' })
    expect(parseBrowserAddress('https://app.example/tab', 'https://app.example')).toEqual({
      ok: false,
      reason: 'app-origin',
    })
  })

  it('rejects malformed hosts and protocol-relative input', () => {
    expect(parseBrowserAddress('http://', APP_ORIGIN)).toEqual({ ok: false, reason: 'invalid' })
    expect(parseBrowserAddress('https://', APP_ORIGIN)).toEqual({ ok: false, reason: 'invalid' })
    expect(parseBrowserAddress('//example.com', APP_ORIGIN)).toEqual({ ok: false, reason: 'invalid' })
    expect(parseBrowserAddress('not a host', APP_ORIGIN)).toEqual({ ok: false, reason: 'invalid' })
    expect(parseBrowserAddress('example.com:99999', APP_ORIGIN)).toEqual({ ok: false, reason: 'invalid' })
  })
})
