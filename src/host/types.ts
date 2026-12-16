import type { IncomingMessage, ServerResponse } from 'node:http'

export interface HostToolRunContext {
  readonly signal: AbortSignal
  readonly agent?: { readonly id: string }
}

export interface HostContentBlock {
  type: 'text'
  text: string
}

export interface HostToolOutput {
  schema: Record<string, unknown>
  render(args: unknown, value: unknown): HostContentBlock[]
}

export interface HostToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
  output: HostToolOutput
  timeoutMs?: number
  execute(args: unknown, exec: HostToolRunContext): Promise<unknown>
}

export interface HostToolsService {
  register(tool: HostToolDefinition): () => void
}

export interface WebRoute {
  kind: 'exact'
  path: string
  handler(req: IncomingMessage, res: ServerResponse): void | Promise<void>
}

export interface WebServerLike {
  getOrigin(): string
  register(route: WebRoute): () => void
}

export interface HostPluginContext {
  effect<T>(fn: () => T, label?: string): T
  inject(names: string[], callback: (ctx: HostPluginContext) => void): void
  tools: HostToolsService
  get(name: string): unknown
}
