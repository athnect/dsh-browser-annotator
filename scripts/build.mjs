import { build } from 'esbuild'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const resolve = (relative) => path.join(root, relative)
const PLUGIN_ID = 'dsh-browser-annotator'

async function readOutput(result) {
  const resultFile = result.outputFiles?.find((file) => file.path.endsWith('.js')) ?? result.outputFiles?.[0]
  if (resultFile === undefined) throw new Error('esbuild produced no output')
  return resultFile.text
}

await mkdir(resolve('lib'), { recursive: true })

const host = await build({
  entryPoints: [resolve('src/index.ts')],
  outfile: resolve('lib/index.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  write: false,
  logLevel: 'silent',
})
await writeFile(resolve('lib/index.js'), await readOutput(host))

let pageAgentSource = ''
const pageAgentEntry = resolve('src/page-agent/index.ts')
if (existsSync(pageAgentEntry)) {
  const agent = await build({
    entryPoints: [pageAgentEntry],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['chrome120'],
    write: false,
    logLevel: 'silent',
  })
  pageAgentSource = await readOutput(agent)
  await mkdir(resolve('dist'), { recursive: true })
  await writeFile(resolve('dist/page-agent.js'), pageAgentSource)
}

const virtualPageAgent = {
  name: 'virtual-page-agent-source',
  setup(buildApi) {
    buildApi.onResolve({ filter: /^virtual:page-agent-source$/ }, () => ({
      path: 'virtual:page-agent-source',
      namespace: 'page-agent-source',
    }))
    buildApi.onLoad({ filter: /.*/, namespace: 'page-agent-source' }, () => ({
      contents: `export default ${JSON.stringify(pageAgentSource)};`,
      loader: 'js',
    }))
  },
}

const client = await build({
  entryPoints: [resolve('src/client/index.tsx')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['chrome120'],
  external: ['react'],
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  write: false,
  logLevel: 'silent',
  legalComments: 'none',
  plugins: [virtualPageAgent],
})
const clientCode = await readOutput(client)
const wrappedClient = [
  'window.__ModuleLoader__.load({',
  `  id: ${JSON.stringify(PLUGIN_ID)},`,
  '  factory(require) {',
  '    const module = { exports: {} };',
  '    const exports = module.exports;',
  clientCode,
  '    const result = module.exports;',
  "    return result && typeof result === 'object' && 'default' in result ? result.default : result;",
  '  },',
  '});',
  '',
].join('\n')
await writeFile(resolve('lib/client.js'), wrappedClient)
