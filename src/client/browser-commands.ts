import { LIMITS, type PendingSelection, type RawSelection } from '../shared/contract'
import type { BridgeCommandOutcome } from '../shared/bridge'
import {
  PRESS_KEYS,
  parseAgentRunResult,
  parseCommandResult,
  type AgentRunCommand,
  type AgentRunOutcome,
  type AnnotationSummary,
  type AnnotateCommandArgs,
  type AnnotationsCommandArgs,
  type BridgeCommandName,
  type BrowserError,
  type BrowserErrorCode,
  type ClickCommandArgs,
  type CommandArgs,
  type CommandResult,
  type NavigateCommandArgs,
  type PressKey,
  type PressKeyCommandArgs,
  type ScrollCommandArgs,
  type SnapshotCommandArgs,
  type SnapshotCommandResult,
  type TypeCommandArgs,
} from '../shared/tools'

export class BrowserCommandFailure extends Error {
  readonly code: BrowserErrorCode

  constructor(code: BrowserErrorCode, message: string) {
    super(message)
    this.name = 'BrowserCommandFailure'
    this.code = code
  }
}

export interface BrowserCommandDeps {
  sessionId: string
  tabId: string
  isVisible(): boolean
  activate(): void
  page(): import('../shared/tools').PageState
  navigate(input: NavigateCommandArgs, signal: AbortSignal): Promise<import('../shared/tools').PageState & { ready: boolean }>
  ensureAgent(timeoutMs: number, signal: AbortSignal): Promise<boolean>
  runAgent(command: AgentRunCommand, signal: AbortSignal): Promise<AgentRunOutcome>
  batch: {
    list(): readonly PendingSelection[]
    add(
      raw: RawSelection,
      comment: string,
    ): { ok: true; selection: PendingSelection; pendingCount: number } | { ok: false; error: BrowserError }
    remove(id: string): boolean
    clear(): void
    summaries(): AnnotationSummary[]
  }
  pickInteractive(
    mode: 'element' | 'region',
    comment: string,
    signal: AbortSignal,
  ): Promise<
    | { ok: true; selection: PendingSelection; pendingCount: number }
    | { ok: false; error: BrowserError }
  >
  native: {
    available(): boolean
    click(center: { x: number; y: number }): Promise<boolean>
    insertText(text: string): Promise<boolean>
    pressKey(key: PressKey): Promise<void>
  }
}

export interface BrowserCommandHandler {
  execute(name: BridgeCommandName, args: CommandArgs, signal: AbortSignal): Promise<BridgeCommandOutcome>
  cancelPending(reason: string): void
}

interface ActiveInteractive {
  controller: AbortController
  pendingCode: BrowserErrorCode | null
}

const REF_PATTERN = /^e[1-9][0-9]*$/

function failure(code: BrowserErrorCode, message: string): BridgeCommandOutcome {
  return { ok: false, error: { code, message: message.slice(0, LIMITS.maxErrorLength) } }
}

function failureFrom(error: BrowserError): BridgeCommandOutcome {
  return failure(error.code, error.message)
}

function failureFromThrown(error: unknown, fallback: BrowserErrorCode): BridgeCommandOutcome {
  if (error instanceof BrowserCommandFailure) return failure(error.code, error.message)
  return failure(fallback, error instanceof Error ? error.message : 'The browser action failed.')
}

function validated(name: BridgeCommandName, raw: CommandResult): BridgeCommandOutcome {
  const result = parseCommandResult(name, raw)
  if (result === null) return failure('internal-error', 'The Browser returned an invalid result.')
  return { ok: true, result }
}

async function runAgentChecked(
  deps: BrowserCommandDeps,
  command: AgentRunCommand,
  signal: AbortSignal,
): Promise<{ ok: true; outcome: Extract<AgentRunOutcome, { ok: true }> } | { ok: false; result: BridgeCommandOutcome }> {
  if (signal.aborted) return { ok: false, result: failure('cancelled', 'The browser command was cancelled.') }
  let raw: AgentRunOutcome
  try {
    raw = await deps.runAgent(command, signal)
  } catch (error) {
    return { ok: false, result: failureFromThrown(error, 'agent-unavailable') }
  }
  if (signal.aborted) return { ok: false, result: failure('cancelled', 'The browser command was cancelled.') }
  const parsed = parseAgentRunResult(command, raw)
  if (parsed === null) {
    return { ok: false, result: failure('internal-error', 'The page returned an invalid result.') }
  }
  if (!parsed.ok) return { ok: false, result: failureFrom(parsed.error) }
  return { ok: true, outcome: parsed }
}

async function ensureAgent(deps: BrowserCommandDeps, signal: AbortSignal): Promise<BridgeCommandOutcome | null> {
  if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
  let ready = false
  try {
    ready = await deps.ensureAgent(3000, signal)
  } catch (error) {
    return failureFromThrown(error, 'agent-unavailable')
  }
  if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
  if (!ready) return failure('agent-unavailable', 'The page agent is not ready. Retry after the page finishes loading.')
  return null
}

export function createBrowserCommandHandler(deps: BrowserCommandDeps): BrowserCommandHandler {
  let activeInteractive: ActiveInteractive | null = null

  async function navigate(args: NavigateCommandArgs, signal: AbortSignal): Promise<BridgeCommandOutcome> {
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    let page: import('../shared/tools').PageState & { ready: boolean }
    try {
      page = await deps.navigate(args, signal)
    } catch (error) {
      return failureFromThrown(error, 'navigation-failed')
    }
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    if (typeof page.error === 'string' && page.error !== '') return failure('navigation-failed', page.error)
    if (!page.ready) return failure('agent-unavailable', 'The page agent did not become ready.')
    const { ready, ...pageState } = page
    return validated('navigate', { page: pageState, ready, loading: pageState.loading })
  }

  async function snapshot(args: SnapshotCommandArgs, signal: AbortSignal): Promise<BridgeCommandOutcome> {
    const notReady = await ensureAgent(deps, signal)
    if (notReady !== null) return notReady
    const command: AgentRunCommand = { action: 'snapshot', ...args }
    const checked = await runAgentChecked(deps, command, signal)
    if (!checked.ok) return checked.result
    if (checked.outcome.action !== 'snapshot') return failure('internal-error', 'The page returned an unexpected snapshot.')
    const result: SnapshotCommandResult = {
      page: deps.page(),
      elements: checked.outcome.elements,
      elementsTruncated: checked.outcome.elementsTruncated,
      annotations: deps.batch.summaries(),
      ...(checked.outcome.text !== undefined ? { text: checked.outcome.text } : {}),
    }
    return validated('snapshot', result)
  }

  async function interactiveAnnotate(
    args: AnnotateCommandArgs,
    signal: AbortSignal,
  ): Promise<BridgeCommandOutcome> {
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    if (!deps.isVisible()) return failure('browser-hidden', 'The Browser tab is not visible.')
    if (deps.batch.list().length >= LIMITS.maxItems) {
      return failure('selection-limit', 'Selection limit reached (12).')
    }
    const controller = new AbortController()
    const onAbort = (): void => controller.abort()
    signal.addEventListener('abort', onAbort, { once: true })
    const active: ActiveInteractive = { controller, pendingCode: null }
    activeInteractive = active
    const comment = args.comment.slice(0, LIMITS.maxCommentLength)
    try {
      const result = await deps.pickInteractive(args.mode, comment, controller.signal)
      if (active.pendingCode !== null) {
        return failure(active.pendingCode, active.pendingCode === 'browser-hidden' ? 'The Browser tab is not visible.' : 'The selection was cancelled.')
      }
      if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
      if (!result.ok) return failureFrom(result.error)
      return validated('annotate', { selection: result.selection, pendingCount: result.pendingCount })
    } finally {
      signal.removeEventListener('abort', onAbort)
      if (activeInteractive === active) activeInteractive = null
    }
  }

  async function annotate(args: AnnotateCommandArgs, signal: AbortSignal): Promise<BridgeCommandOutcome> {
    if (args.target === undefined) return interactiveAnnotate(args, signal)
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    if (deps.batch.list().length >= LIMITS.maxItems) return failure('selection-limit', 'Selection limit reached (12).')
    const notReady = await ensureAgent(deps, signal)
    if (notReady !== null) return notReady
    const target = args.target
    const command: AgentRunCommand =
      'ref' in target
        ? { action: 'annotate_ref', ref: target.ref }
        : { action: 'annotate_region', rect: target.rect }
    const checked = await runAgentChecked(deps, command, signal)
    if (!checked.ok) return checked.result
    if (checked.outcome.action === 'snapshot') return failure('internal-error', 'The page returned an unexpected selection.')
    if (checked.outcome.action === 'annotate_ref' && checked.outcome.selection.scope !== 'element') {
      return failure('invalid-target', 'The page returned an unexpected element selection.')
    }
    if (checked.outcome.action === 'annotate_region' && checked.outcome.selection.scope !== 'region') {
      return failure('invalid-target', 'The page returned an unexpected region selection.')
    }
    if (
      checked.outcome.action !== 'annotate_ref' &&
      checked.outcome.action !== 'annotate_region'
    ) {
      return failure('internal-error', 'The page returned an unexpected selection.')
    }
    const added = deps.batch.add(checked.outcome.selection, args.comment.slice(0, LIMITS.maxCommentLength))
    if (!added.ok) return failureFrom(added.error)
    return validated('annotate', { selection: added.selection, pendingCount: added.pendingCount })
  }

  function annotations(args: AnnotationsCommandArgs, signal: AbortSignal): BridgeCommandOutcome {
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    if (args.action === 'remove') {
      if (args.id === undefined) return failure('invalid-target', 'An annotation id is required.')
      if (!deps.batch.remove(args.id)) return failure('not-found', 'That annotation is not in the pending batch.')
      const summaries = deps.batch.summaries()
      return validated('annotations', { count: summaries.length, items: summaries })
    }
    if (args.action === 'clear') {
      deps.batch.clear()
      return validated('annotations', { count: 0, items: [] })
    }
    const items = deps.batch.list()
    const summaries = deps.batch.summaries()
    if (args.detail === 'summary') {
      return validated('annotations', { count: summaries.length, items: summaries })
    }
    let total = 0
    const full: PendingSelection[] = []
    for (const item of items) {
      const size = JSON.stringify(item).length
      if (total + size > LIMITS.maxContextLength) {
        return validated('annotations', { count: summaries.length, items: summaries, truncated: true })
      }
      total += size
      full.push(item)
    }
    return validated('annotations', { count: full.length, items: full })
  }

  async function click(args: ClickCommandArgs, signal: AbortSignal): Promise<BridgeCommandOutcome> {
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    if (!REF_PATTERN.test(args.ref)) return failure('invalid-target', 'A snapshot element reference is required.')
    const notReady = await ensureAgent(deps, signal)
    if (notReady !== null) return notReady
    const prepared = await runAgentChecked(deps, { action: 'prepare_click', ref: args.ref }, signal)
    if (!prepared.ok) return prepared.result
    if (prepared.outcome.action !== 'prepare_click') {
      return failure('internal-error', 'The page returned an unexpected click target.')
    }
    let via: 'native' | 'dom' = 'dom'
    if (deps.native.available()) {
      let clicked = false
      try {
        clicked = await deps.native.click(prepared.outcome.center)
      } catch {
        clicked = false
      }
      if (clicked) via = 'native'
    }
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    if (via === 'dom') {
      const fallback = await runAgentChecked(deps, { action: 'click_fallback', ref: args.ref }, signal)
      if (!fallback.ok) return fallback.result
      if (fallback.outcome.action !== 'click_fallback') {
        return failure('internal-error', 'The page returned an unexpected click result.')
      }
    }
    return validated('click', { target: prepared.outcome.target, via, page: deps.page() })
  }

  async function typeText(args: TypeCommandArgs, signal: AbortSignal): Promise<BridgeCommandOutcome> {
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    if (!REF_PATTERN.test(args.ref)) return failure('invalid-target', 'A snapshot element reference is required.')
    if (args.text.length > LIMITS.maxTypeTextLength) {
      return failure('invalid-command', `Text is longer than ${LIMITS.maxTypeTextLength} characters.`)
    }
    if (typeof args.submit !== 'boolean') return failure('invalid-command', 'The submit flag must be a boolean.')
    const notReady = await ensureAgent(deps, signal)
    if (notReady !== null) return notReady
    const prepared = await runAgentChecked(deps, { action: 'prepare_type', ref: args.ref }, signal)
    if (!prepared.ok) return prepared.result
    if (prepared.outcome.action !== 'prepare_type') {
      return failure('internal-error', 'The page returned an unexpected typing target.')
    }
    let inserted = false
    if (deps.native.available()) {
      try {
        inserted = await deps.native.insertText(args.text)
      } catch {
        inserted = false
      }
    }
    if (!inserted) {
      const fallback = await runAgentChecked(
        deps,
        { action: 'type_fallback', ref: args.ref, text: args.text },
        signal,
      )
      if (!fallback.ok) return fallback.result
      if (fallback.outcome.action !== 'type_fallback') {
        return failure('internal-error', 'The page returned an unexpected typing result.')
      }
    }
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    let submitted = false
    if (args.submit) {
      let nativeSubmitted = false
      if (deps.native.available()) {
        try {
          await deps.native.pressKey('Enter')
          nativeSubmitted = true
        } catch {
          nativeSubmitted = false
        }
      }
      if (!nativeSubmitted) {
        const fallback = await runAgentChecked(deps, { action: 'press_fallback', key: 'Enter' }, signal)
        if (!fallback.ok) return fallback.result
        if (fallback.outcome.action !== 'press_fallback') {
          return failure('internal-error', 'The page returned an unexpected submit result.')
        }
      }
      submitted = true
    }
    return validated('type', {
      target: prepared.outcome.target,
      insertedLength: args.text.length,
      submitted,
      page: deps.page(),
    })
  }

  async function pressKey(args: PressKeyCommandArgs, signal: AbortSignal): Promise<BridgeCommandOutcome> {
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    if (!(PRESS_KEYS as readonly string[]).includes(args.key)) {
      return failure('invalid-command', 'That key is not supported.')
    }
    const notReady = await ensureAgent(deps, signal)
    if (notReady !== null) return notReady
    let via: 'native' | 'dom' = 'dom'
    let pressed = false
    if (deps.native.available()) {
      try {
        await deps.native.pressKey(args.key)
        pressed = true
      } catch {
        pressed = false
      }
    }
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    if (pressed) {
      via = 'native'
    } else {
      const fallback = await runAgentChecked(deps, { action: 'press_fallback', key: args.key }, signal)
      if (!fallback.ok) return fallback.result
      if (fallback.outcome.action !== 'press_fallback') {
        return failure('internal-error', 'The page returned an unexpected key result.')
      }
    }
    return validated('press_key', { key: args.key, via, page: deps.page() })
  }

  async function scroll(args: ScrollCommandArgs, signal: AbortSignal): Promise<BridgeCommandOutcome> {
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    const hasRef = args.ref !== undefined
    const hasDirection = args.direction !== undefined
    if (hasRef === hasDirection) {
      return failure('invalid-command', 'Supply exactly one of ref or direction.')
    }
    let command: AgentRunCommand
    if (hasRef) {
      if (!REF_PATTERN.test(args.ref!)) return failure('invalid-target', 'A snapshot element reference is required.')
      if (args.amount !== undefined) return failure('invalid-command', 'An element scroll does not take an amount.')
      command = { action: 'scroll', ref: args.ref! }
    } else {
      const direction = args.direction!
      if (direction !== 'up' && direction !== 'down' && direction !== 'left' && direction !== 'right') {
        return failure('invalid-command', 'That scroll direction is not supported.')
      }
      const amount = args.amount ?? 600
      if (!Number.isInteger(amount) || amount < 1 || amount > LIMITS.maxScrollAmount) {
        return failure('invalid-command', `Scroll amount must be between 1 and ${LIMITS.maxScrollAmount}.`)
      }
      command = { action: 'scroll', direction, amount }
    }
    const notReady = await ensureAgent(deps, signal)
    if (notReady !== null) return notReady
    const checked = await runAgentChecked(deps, command, signal)
    if (!checked.ok) return checked.result
    if (checked.outcome.action !== 'scroll') {
      return failure('internal-error', 'The page returned an unexpected scroll result.')
    }
    return validated('scroll', {
      scroll: checked.outcome.scroll,
      page: deps.page(),
      ...(checked.outcome.target !== undefined ? { target: checked.outcome.target } : {}),
    })
  }

  async function dispatch(
    name: BridgeCommandName,
    args: CommandArgs,
    signal: AbortSignal,
  ): Promise<BridgeCommandOutcome> {
    if (signal.aborted) return failure('cancelled', 'The browser command was cancelled.')
    switch (name) {
      case 'navigate':
        return navigate(args as NavigateCommandArgs, signal)
      case 'snapshot':
        return snapshot(args as SnapshotCommandArgs, signal)
      case 'annotate':
        return annotate(args as AnnotateCommandArgs, signal)
      case 'annotations':
        return annotations(args as AnnotationsCommandArgs, signal)
      case 'click':
        return click(args as ClickCommandArgs, signal)
      case 'type':
        return typeText(args as TypeCommandArgs, signal)
      case 'press_key':
        return pressKey(args as PressKeyCommandArgs, signal)
      case 'scroll':
        return scroll(args as ScrollCommandArgs, signal)
    }
  }

  return {
    execute(name, args, signal) {
      return dispatch(name, args, signal).catch((error: unknown) =>
        signal.aborted
          ? failure('cancelled', 'The browser command was cancelled.')
          : failureFromThrown(error, 'internal-error'),
      )
    },
    cancelPending(reason) {
      if (activeInteractive === null) return
      activeInteractive.pendingCode = reason === 'browser-hidden' ? 'browser-hidden' : 'cancelled'
      activeInteractive.controller.abort()
    },
  }
}
