const CJK_PATTERN = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/u

const FORBIDDEN_RUNTIME = [
  { label: 'fetch(', pattern: /\bfetch\s*\(/ },
  { label: 'XMLHttpRequest', pattern: /\bXMLHttpRequest\b/ },
  { label: 'WebSocket', pattern: /\bWebSocket\b/ },
  { label: 'EventSource', pattern: /\bEventSource\b/ },
  { label: 'sendBeacon', pattern: /\bsendBeacon\b/ },
  { label: 'remote URL literal', pattern: /https?:\/\//i },
]

const HOME_PATH_PATTERN = new RegExp('(?:^|[^A-Za-z0-9_])/(?:Users|home)/[A-Za-z0-9._-]+')
const WINDOWS_HOME_PATTERN = new RegExp('[A-Za-z]:\\\\Users\\\\[^\\\\\\s]+')
const PRIVATE_URL_PATTERN = new RegExp(
  'https?://(?:localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0|\\[::1\\]|10\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}|192\\.168\\.\\d{1,3}\\.\\d{1,3}|172\\.(?:1[6-9]|2\\d|3[01])\\.\\d{1,3}\\.\\d{1,3}|[a-z0-9-]+\\.(?:local|internal))(?::\\d+)?',
  'i',
)

const INSTALL_LIFECYCLE_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepare']

export function containsCjk(text) {
  return CJK_PATTERN.test(text)
}

const BRIDGE_NETWORK_ALLOWLIST = new Set(['src/client/bridge.ts', 'lib/client.js'])

export function forbiddenRuntimeApi(text, relativePath) {
  for (const { label, pattern } of FORBIDDEN_RUNTIME) {
    if (
      relativePath !== undefined &&
      BRIDGE_NETWORK_ALLOWLIST.has(relativePath) &&
      (label === 'fetch(' || label === 'EventSource')
    ) {
      continue
    }
    if (pattern.test(text)) return label
  }
  return null
}

export function findPrivateMetadata(text) {
  const findings = []
  if (HOME_PATH_PATTERN.test(text)) findings.push('absolute home path')
  if (WINDOWS_HOME_PATTERN.test(text)) findings.push('absolute Windows home path')
  if (PRIVATE_URL_PATTERN.test(text)) findings.push('private network URL')
  return findings
}

export function validatePackage(manifest) {
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    return ['package.json must be an object']
  }
  const errors = []
  if (manifest.name !== 'dsh-browser-annotator') errors.push('package name must be "dsh-browser-annotator"')
  if (manifest.license !== 'MIT') errors.push('package license must be MIT')
  if (manifest.dependencies !== undefined) errors.push('runtime dependencies are not allowed')
  const scripts = typeof manifest.scripts === 'object' && manifest.scripts !== null ? manifest.scripts : {}
  for (const name of INSTALL_LIFECYCLE_SCRIPTS) {
    if (typeof scripts[name] === 'string' && scripts[name].trim() !== '') {
      errors.push(`install lifecycle script "${name}" is not allowed`)
    }
  }
  if (manifest.dsh?.bundle?.patch !== './cordis.patch.yml') {
    errors.push('dsh.bundle.patch must be "./cordis.patch.yml"')
  }
  if (manifest.dsh?.client?.platform !== 'web') errors.push('dsh.client.platform must be "web"')
  if (typeof manifest.engines?.node !== 'string' || manifest.engines.node.trim() === '') {
    errors.push('engines.node is required')
  }
  if (typeof manifest.engines?.dsh !== 'string' || manifest.engines.dsh.trim() === '') {
    errors.push('engines.dsh is required')
  }
  if (
    typeof manifest.repository?.url !== 'string' ||
    !manifest.repository.url.includes('github.com/athnect/dsh-browser-annotator')
  ) {
    errors.push('repository.url must point at github.com/athnect/dsh-browser-annotator')
  }
  return errors
}
