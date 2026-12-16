import { createBrowserBridge } from './host/bridge'
import { registerRecordingRoute, type RecordingAttachmentReader } from './host/recording-route'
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
    webCtx.inject(['attachments'], (attachmentCtx) => {
      const attachments = attachmentCtx.get('attachments') as RecordingAttachmentReader | undefined
      if (attachments === undefined || typeof attachments.readFileStream !== 'function') return
      attachmentCtx.effect(
        () => registerRecordingRoute(webServer, attachments),
        'dsh-browser-annotator: recording preview route',
      )
    })
  })
}
