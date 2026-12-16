// @vitest-environment jsdom
import * as React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BrowserTitle } from '../../src/client/BrowserTitle'
import { LegacyAnnotatorNotice } from '../../src/client/LegacyAnnotatorNotice'
import { checkpointKey } from '../../src/client/checkpoint'
import { getTitle, removeTitle, setTitle } from '../../src/client/title-store'
import {
  INITIAL_URL,
  PAGE_TWO_URL,
  TITLE,
  agentState,
  browserUrl,
  cleanupBrowserHarness,
  createBrowserHarness,
  startReady,
} from './browser-harness'

const KEY = checkpointKey('session-1', 'tab-1')

afterEach(() => {
  cleanupBrowserHarness()
})

describe('Browser shell', () => {
  it('loads the initial URL, updates title/address, and preserves refresh, external, and popup actions', async () => {
    const harness = createBrowserHarness()
    await startReady(harness, INITIAL_URL)
    const view = harness.views[0]!
    expect(view.loadURLs).toEqual([INITIAL_URL])
    expect((screen.getByLabelText('Page URL') as HTMLInputElement).value).toBe(INITIAL_URL)
    expect(getTitle('session-1', 'tab-1')).toBe(TITLE)
    expect(harness.bindCommands).toHaveBeenCalled()

    act(() => {
      harness.refreshCommand?.()
    })
    expect(view.reloadCalls).toBe(1)

    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    fireEvent.click(screen.getByRole('button', { name: 'Open externally' }))
    expect(openSpy).toHaveBeenCalledWith(INITIAL_URL, '_blank', 'noopener,noreferrer')

    act(() => {
      harness.bridge.openUrl('https://shop.example/popup')
    })
    expect(harness.openTab).toHaveBeenCalledWith('browser', {
      params: { url: 'https://shop.example/popup' },
      revealIfOpened: false,
    })
  })

  it('renders the title slot from the shared store with a Browser fallback', () => {
    const harness = createBrowserHarness()
    removeTitle('session-1', 'tab-1')
    const view = render(<BrowserTitle sessionId="session-1" useTabInfo={harness.useTabInfo} />)
    expect(screen.getByText('Browser')).toBeTruthy()
    act(() => {
      setTitle('session-1', 'tab-1', 'Checkout')
    })
    expect(screen.getByText('Checkout')).toBeTruthy()
    act(() => {
      removeTitle('session-1', 'tab-1')
    })
    expect(screen.getByText('Browser')).toBeTruthy()
    view.unmount()
  })

  it('keeps agent readiness across did-start-loading and ignores subframe loading noise', async () => {
    const harness = createBrowserHarness()
    await startReady(harness, INITIAL_URL)
    const view = harness.views[0]!
    act(() => {
      view.emitStartLoading()
    })
    expect(agentState()).toBe('ready')
    expect(screen.queryByRole('alert')).toBeNull()
    act(() => {
      view.emitStopLoading()
    })
    expect(agentState()).toBe('ready')
  })

  it('fails a hung probe with an actionable reason and recovers on Retry', async () => {
    const harness = createBrowserHarness()
    await startReady(harness, INITIAL_URL)
    const view = harness.views[0]!
    view.deferProbes = 1
    act(() => {
      view.emitPageNavigation(PAGE_TWO_URL, 'Cart')
    })
    await waitFor(
      () => {
        expect(agentState()).toBe('failed')
      },
      { timeout: 4000 },
    )
    expect(screen.getByText('The page did not respond while the annotator started. Try Retry.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(
      () => {
        expect(agentState()).toBe('ready')
      },
      { timeout: 3000 },
    )
    expect(browserUrl()).toBe(PAGE_TWO_URL)
    act(() => {
      for (const resolve of view.pendingProbes) resolve(1)
    })
    await waitFor(() => expect(agentState()).toBe('ready'))
  }, 9000)

  it('reports unavailable executeJavaScript without hanging', async () => {
    const harness = createBrowserHarness({ initialUrl: null })
    harness.render()
    await waitFor(() => {
      expect(harness.views).toHaveLength(1)
    })
    const view = harness.views[0]!
    ;(view as unknown as { executeJavaScript?: unknown }).executeJavaScript = undefined
    act(() => {
      view.emitDomReady()
    })
    await waitFor(
      () => {
        expect(agentState()).toBe('failed')
      },
      { timeout: 3000 },
    )
    expect(
      screen.getByText('This DSH build does not allow the annotator to run in the Browser guest.'),
    ).toBeTruthy()
  })

  it('ignores a stale probe that resolves after a newer navigation is ready', async () => {
    const harness = createBrowserHarness()
    await startReady(harness, INITIAL_URL)
    const view = harness.views[0]!
    view.deferProbes = 1
    act(() => {
      view.emitPageNavigation(PAGE_TWO_URL, 'Cart')
    })
    await waitFor(() => {
      if (view.pendingProbes.length !== 1) throw new Error('waiting for deferred probe')
    })
    act(() => {
      view.emitPageNavigation(INITIAL_URL, 'Checkout')
    })
    await waitFor(
      () => {
        expect(agentState()).toBe('ready')
        expect(browserUrl()).toBe(INITIAL_URL)
      },
      { timeout: 3000 },
    )
    act(() => {
      view.pendingProbes[0]!(0)
    })
    await waitFor(() => expect(agentState()).toBe('ready'))
    expect(browserUrl()).toBe(INITIAL_URL)
  })

  it('offers restore without auto-loading and writes checkpoints after navigation', async () => {
    const harness = createBrowserHarness({ initialUrl: null })
    window.localStorage.setItem(KEY, JSON.stringify({ url: PAGE_TWO_URL, title: 'Saved cart' }))
    harness.render()
    await waitFor(() => {
      expect(harness.views).toHaveLength(1)
    })
    await act(async () => {
      harness.views[0]!.emitDomReady()
    })
    await waitFor(() => expect(agentState()).toBe('ready'), { timeout: 3000 })
    expect(harness.views[0]!.loadURLs).toEqual([])
    expect(screen.getByText('Restore this page?')).toBeTruthy()
    expect(screen.getByText('Saved cart')).toBeTruthy()
    expect(screen.getByText(PAGE_TWO_URL)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await waitFor(
      () => {
        expect(harness.views[0]!.loadURLs).toContain(PAGE_TWO_URL)
        expect(browserUrl()).toBe(PAGE_TWO_URL)
        expect(agentState()).toBe('ready')
      },
      { timeout: 4000 },
    )
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? '{}')).toMatchObject({
      url: PAGE_TWO_URL,
      title: TITLE,
    })
  })

  it('keeps the page mounted while the tab is hidden', async () => {
    const harness = createBrowserHarness()
    await startReady(harness, INITIAL_URL)
    const view = harness.views[0]!
    act(() => {
      harness.setVisible(false)
    })
    expect(view.isConnected).toBe(true)
    expect(harness.bridge.acquire).toHaveBeenCalledTimes(1)
    expect(getTitle('session-1', 'tab-1')).toBe(TITLE)
    act(() => {
      harness.setVisible(true)
    })
    expect(view.isConnected).toBe(true)
    expect(agentState()).toBe('ready')
  })

  it('releases the lease once on close and removes the checkpoint when the tab is gone', async () => {
    const harness = createBrowserHarness()
    await startReady(harness, INITIAL_URL)
    expect(window.localStorage.getItem(KEY)).not.toBeNull()
    harness.setTabOpen(false)
    act(() => {
      harness.abortController.abort()
    })
    harness.unmount()
    await waitFor(() => {
      expect(harness.bridge.release).toHaveBeenCalledTimes(1)
    })
    await waitFor(() => {
      expect(window.localStorage.getItem(KEY)).toBeNull()
    })
  })

  it('renders the legacy notice with Open Browser and Close actions', () => {
    const harness = createBrowserHarness()
    render(<LegacyAnnotatorNotice t={harness.t} useTabInfo={harness.useTabInfo} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open Browser' }))
    expect(harness.openTab).toHaveBeenCalledWith('browser', { revealIfOpened: false })
    expect(harness.close).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(harness.close).toHaveBeenCalledTimes(2)
  })
})
