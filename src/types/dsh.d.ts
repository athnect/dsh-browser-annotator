export {}

declare global {
  interface DshModuleLoaderEntry {
    readonly id: string
    factory(require: (id: string) => unknown): unknown
  }

  interface Window {
    __ModuleLoader__?: {
      load(entry: DshModuleLoaderEntry): void
    }
  }

  interface DesktopBrowserReservation {
    readonly lease: string
    readonly partition: string
  }

  interface DesktopBrowserBridge {
    acquire(workspace: string): Promise<DesktopBrowserReservation>
    release(lease: string): Promise<void>
    onOpenRequested(lease: string, listener: (url: string) => void): () => void
  }

  interface DshDesktopBridge {
    readonly protocolVersion: number
    readonly browser?: DesktopBrowserBridge
  }

  var dshDesktop: DshDesktopBridge | undefined
}
