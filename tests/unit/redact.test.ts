import { describe, expect, it } from 'vitest'
import { redactSecrets } from '../../src/shared/redact'

describe('redactSecrets', () => {
  it('redacts credential-looking tokens and assignments', () => {
    const samples = [
      'API key: sk-live-secret-123456',
      'Stripe key sk_live_1234567890abcdef and rk_live_1234567890abcdef',
      'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
      'Authorization: Bearer abcdefghijklmnop',
      'token=abcdefgh12345678',
      'AKIAABCDEFGHIJKLMNOP',
    ]
    for (const sample of samples) {
      expect(redactSecrets(sample)).toContain('[redacted]')
      expect(redactSecrets(sample)).not.toBe(sample)
    }
  })

  it('leaves ordinary copy and short values alone', () => {
    expect(redactSecrets('Save changes')).toBe('Save changes')
    expect(redactSecrets('Order total: $42.00')).toBe('Order total: $42.00')
    expect(redactSecrets('token: short')).toBe('token: short')
    expect(redactSecrets('Password: required')).toBe('Password: required')
    expect(redactSecrets('Token: generated')).toBe('Token: generated')
  })
})
