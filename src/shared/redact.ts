const SECRET_PATTERNS: readonly RegExp[] = [
  /\b(?:sk|rk|pk)[_-](?:live[_-]|test[_-]|prod[_-])?[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+_/-]{12,}=*/gi,
  /\b(?:api[\s_-]?key|apikey|access[\s_-]?token|auth[\s_-]?token|refresh[\s_-]?token|client[\s_-]?secret|secret[\s_-]?key|password|passwd|token|secret)\s*[:=]\s*["']?(?=[A-Za-z0-9._~+_/-]{8,})(?=[A-Za-z0-9._~+_/-]*[0-9._~+_/-])[A-Za-z0-9._~+_/-]{8,}["']?/gi,
]

export function redactSecrets(value: string): string {
  let text = value
  for (const pattern of SECRET_PATTERNS) text = text.replace(pattern, '[redacted]')
  return text
}
