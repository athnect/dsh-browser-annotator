import { defineConfig } from 'vitest/config'

const pageAgentStub = '/* page-agent-stub */'

export default defineConfig({
  plugins: [
    {
      name: 'virtual-page-agent-source',
      enforce: 'pre',
      resolveId(id) {
        return id === 'virtual:page-agent-source' ? '\0virtual:page-agent-source' : null
      },
      load(id) {
        return id === '\0virtual:page-agent-source' ? `export default ${JSON.stringify(pageAgentStub)}` : null
      },
    },
  ],
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/client/**/*.test.{ts,tsx}'],
  },
})
