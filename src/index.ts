import { createBrowserBridge } from './host/bridge'
import { registerBridgeRoutes } from './host/routes'
import { createBrowserToolDefinitions } from './host/tools'
import type { HostPluginContext, HostToolDefinition, WebServerLike } from './host/types'

export const name = 'dsh-browser-annotator'

export const inject = ['tools']

export function apply(ctx: HostPluginContext): void {
  const bridge = createBrowserBridge()
  ctx.effect(() => () => bridge.dispose(), 'dsh-browser-annotator: bridge')
  for (const tool of createBrowserToolDefinitions(bridge) as HostToolDefinition[]) {
    ctx.effect(() => ctx.tools.register(tool), `dsh-browser-annotator: ${tool.name}`)
  }
  ctx.inject(['webServer'], (webCtx) => {
    const webServer = webCtx.get('webServer') as WebServerLike | undefined
    if (webServer === undefined || typeof webServer.register !== 'function') return
    webCtx.effect(() => registerBridgeRoutes(webServer, bridge), 'dsh-browser-annotator: bridge routes')
  })
}
