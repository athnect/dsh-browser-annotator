import type { ComponentType } from 'react'
import type { BrowserTabExecutor } from './bridge'

export type Translate = (key: string, params?: Record<string, unknown>) => string

export interface QuoteSummary {
  label: string
  title: string
  detail?: string
  body: string
}

export interface InputActions {
  insertQuote(text: string, summary?: QuoteSummary): boolean
  addAttachments(ids: readonly string[]): boolean
  removeAttachment(id: string): boolean
}

export interface DraftAttachment {
  readonly id: string
}

export interface ConversationService {
  createDrafts(
    sessionId: string,
    files: readonly File[],
    uploadImages: boolean,
  ): readonly DraftAttachment[]
  releaseDraftAttachments(attachments: readonly DraftAttachment[]): void
  releaseDraftAttachment(id: string): void
}

export type PromptContentPart =
  | { type: 'text'; text: string }
  | { type: 'file'; receiptId: string }

export interface SessionFace {
  prompt(
    content: readonly PromptContentPart[],
    mode: 'queue',
    signal?: AbortSignal,
  ): Promise<{ ok: boolean }>
  getSnapshot?(): { readonly subagent: unknown }
}

export interface SessionBinding {
  session: SessionFace
}

export interface SessionsService {
  binding(sessionId: string): SessionBinding | undefined
}

export type FileUploadResult =
  | { ok: true; value: { receiptId: string } }
  | { ok: false; error?: unknown }

export type ImageUploadResult = FileUploadResult

export interface FileUploadService {
  upload?(
    sessionId: string,
    data: Blob,
    name?: string,
    signal?: AbortSignal,
  ): Promise<FileUploadResult>
  uploadImage(
    sessionId: string,
    data: Blob,
    mediaType: 'image/png',
    name?: string,
    signal?: AbortSignal,
  ): Promise<ImageUploadResult>
}

export interface TabActions {
  openTab?: (
    kind: string,
    options?: { params?: Record<string, unknown>; revealIfOpened?: boolean; replaceTab?: boolean },
  ) => void
  close?: () => void
  bindCommands?: (commands: { refresh?: () => void }) => (() => void) | void
}

export interface TabInfo {
  id: string
  title?: string
  visible?: boolean
  navigation?: { params?: Record<string, unknown>; revision?: number }
  actions?: TabActions
  signal?: AbortSignal
}

export type UseTabInfo = () => { tab: TabInfo }

export interface WorkspaceSnapshot {
  phase: string
  items: Array<{ path: string; sessionIds: string[] }>
}

export type UseWorkspaces = (selector: (snapshot: WorkspaceSnapshot) => unknown) => unknown

export interface BrowserTabProps {
  sessionId: string
  useTabInfo: UseTabInfo
  useWorkspaces?: UseWorkspaces
  inputActions?: InputActions
  conversation?: ConversationService
  t: Translate
  sessions: SessionsService
  fileUpload: FileUploadService
  isTabOpen?: (sessionId: string, tabId: string) => boolean
  bridge?: BrowserBridgeHandle
}

export interface BrowserBridgeHandle {
  registerTab(executor: BrowserTabExecutor): () => void
  markTabActive(sessionId: string, tabId: string): void
}

export interface WebviewElement extends HTMLElement {
  loadURL(url: string): Promise<void>
  getURL(): string
  getTitle(): string
  isLoading(): boolean
  canGoBack(): boolean
  canGoForward(): boolean
  goBack(): void
  goForward(): void
  reload(): void
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>
  capturePage(): Promise<{ toDataURL(): string }>
  clearHistory?(): void
  sendInputEvent?(event: WebviewInputEvent): Promise<void> | void
  insertText?(text: string): Promise<void> | void
}

export interface WebviewMouseInputEvent {
  type: 'mouseMove' | 'mouseDown' | 'mouseUp'
  x: number
  y: number
  button?: 'left'
  clickCount?: number
}

export interface WebviewKeyboardInputEvent {
  type: 'keyDown' | 'keyUp' | 'char'
  keyCode: string
}

export type WebviewInputEvent = WebviewMouseInputEvent | WebviewKeyboardInputEvent

export interface SlotRegistrationOptions {
  name: string
  key?: string
  id?: string
  locale?: string
  priority?: number
  inject?: (...args: any[]) => Record<string, unknown>
}

export interface SlotRegistry {
  inject(name: string, callback: () => unknown): unknown
  register(options: SlotRegistrationOptions, component: ComponentType<any>): unknown
}

export interface GuideEntry {
  id: string
  order?: number
  title: () => string
  description?: () => string
  icon?: ComponentType<any>
  commandId?: string
}

export interface TabDefinition {
  id: string
  kind: string
  multiple?: boolean
  keepMounted?: boolean
  title: (address?: unknown) => string
  guide?: GuideEntry[]
}

export interface SidebarRightTabs {
  register(definition: TabDefinition): unknown
}

export interface SidebarRightService {
  mounted: { getSnapshot(): string | undefined }
  isExpanded(): boolean
  toggleExpanded(): void
  focus(tabId: string): void
  openTab(kind: string, options?: { params?: Record<string, unknown>; revealIfOpened?: boolean }): void
  openTabs: { getSnapshot(): Array<{ sessionId: string; tabId: string }> }
}

export interface LocaleService {
  bind(ns: string): Translate
  register(ns: string, locale: string, dict: Record<string, string>): () => void
}

export interface DshClientContext {
  locale: LocaleService
  effect<T>(fn: () => T, label?: string): T
  inject(names: readonly string[], callback: (deps: DshClientContext) => void): unknown
  slots: SlotRegistry
  sidebarRightTabs: SidebarRightTabs
  sidebarRight: SidebarRightService
  sessions: SessionsService
  fileUpload: FileUploadService
  conversation: ConversationService
}

export interface DshClientPlugin {
  inject: string[]
  apply(ctx: DshClientContext): void
}
