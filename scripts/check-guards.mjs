import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { containsCjk, findPrivateMetadata, forbiddenRuntimeApi, validatePackage } from './guards-lib.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.pdf',
  '.zip',
  '.gz',
  '.tgz',
  '.map',
  '.node',
  '.dylib',
  '.so',
  '.dll',
  '.exe',
])
const REQUIRED_FILES = [
  'package.json',
  'LICENSE',
  'README.md',
  'CONTRIBUTING.md',
  'CODE_OF_CONDUCT.md',
  'SECURITY.md',
  'CHANGELOG.md',
  'lib/index.js',
  'lib/client.js',
  'dist/page-agent.js',
  'cordis.patch.yml',
  '.github/workflows/ci.yml',
  'docs/assets/design-preview.html',
  'docs/assets/design-preview.png',
  'docs/superpowers/specs/2026-12-16-dsh-browser-annotator-design.md',
  'docs/superpowers/specs/2026-12-16-internal-browser-annotator-design.md',
  'docs/superpowers/plans/2026-12-16-internal-browser-annotator.md',
  'docs/superpowers/specs/2026-12-17-floating-feedback-overlay-design.md',
]

function listRepositoryFiles() {
  try {
    const output = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    })
    return [...new Set(output.split('\0').filter(Boolean))]
  } catch {
    const files = []
    const skip = new Set(['.git', 'node_modules', '.superpowers', 'coverage', 'playwright-report', 'test-results'])
    const walk = (directory) => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (skip.has(entry.name)) continue
        const absolute = path.join(directory, entry.name)
        if (entry.isDirectory()) walk(absolute)
        else if (entry.isFile()) files.push(path.relative(root, absolute).split(path.sep).join('/'))
      }
    }
    walk(root)
    return files
  }
}

function isTextFile(relative) {
  return !BINARY_EXTENSIONS.has(path.extname(relative).toLowerCase())
}

function isRuntimeFile(relative) {
  return relative.startsWith('src/') || relative.startsWith('lib/') || relative === 'dist/page-agent.js'
}

const problems = []
const files = listRepositoryFiles().filter((relative) => {
  try {
    return statSync(path.join(root, relative)).isFile()
  } catch {
    return false
  }
})

if (!existsSync(path.join(root, 'LICENSE'))) {
  problems.push('LICENSE is missing')
} else if (!readFileSync(path.join(root, 'LICENSE'), 'utf8').includes('MIT License')) {
  problems.push('LICENSE is not the MIT license')
}

for (const required of REQUIRED_FILES) {
  if (!existsSync(path.join(root, required))) problems.push(`required file is missing: ${required}`)
}

try {
  const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
  for (const error of validatePackage(manifest)) problems.push(`package.json: ${error}`)
} catch (error) {
  problems.push(`package.json could not be read: ${error instanceof Error ? error.message : String(error)}`)
}

let textCount = 0
for (const relative of files) {
  if (!isTextFile(relative)) continue
  let text
  try {
    text = readFileSync(path.join(root, relative), 'utf8')
  } catch {
    continue
  }
  textCount += 1
  if (containsCjk(text)) problems.push(`${relative}: contains CJK code points`)
  for (const finding of findPrivateMetadata(text)) {
    problems.push(`${relative}: ${finding}`)
  }
  if (isRuntimeFile(relative)) {
    const forbidden = forbiddenRuntimeApi(text, relative)
    if (forbidden !== null) problems.push(`${relative}: forbidden runtime API or URL (${forbidden})`)
  }
}

if (problems.length > 0) {
  console.error('Repository guards failed:')
  for (const problem of problems) console.error(`- ${problem}`)
  process.exitCode = 1
} else {
  console.log(`Repository guards passed (${textCount} text files scanned).`)
}
