import * as React from 'react'
import type { Translate } from './dsh-types'

export interface BrowserBarProps {
  address: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  disabled: boolean
  annotationToggle?: React.ReactNode
  t: Translate
  onAddressChange(value: string): void
  onSubmit(): void
  onBack(): void
  onForward(): void
  onReload(): void
  onOpenExternal?: () => void
}

export function BrowserBar({
  address,
  loading,
  canGoBack,
  canGoForward,
  disabled,
  annotationToggle,
  t,
  onAddressChange,
  onSubmit,
  onBack,
  onForward,
  onReload,
  onOpenExternal,
}: BrowserBarProps): React.ReactElement {
  return (
    <div className="dsh-browser-annotator-bar">
      <div className="dsh-browser-annotator-bar__nav">
        <button
          type="button"
          className="dsh-browser-annotator-icon-button"
          aria-label={t('browser.back')}
          title={t('browser.back')}
          disabled={disabled || !canGoBack}
          onClick={onBack}
        >
          {'\u2190'}
        </button>
        <button
          type="button"
          className="dsh-browser-annotator-icon-button"
          aria-label={t('browser.forward')}
          title={t('browser.forward')}
          disabled={disabled || !canGoForward}
          onClick={onForward}
        >
          {'\u2192'}
        </button>
        <button
          type="button"
          className="dsh-browser-annotator-icon-button"
          aria-label={t('browser.reload')}
          title={t('browser.reload')}
          disabled={disabled}
          onClick={onReload}
        >
          {'\u21bb'}
        </button>
      </div>
      <form
        className="dsh-browser-annotator-bar__form"
        aria-busy={loading}
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit()
        }}
      >
        <input
          className="dsh-browser-annotator-input"
          type="text"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          aria-label={t('browser.urlLabel')}
          placeholder={t('browser.urlPlaceholder')}
          value={address}
          disabled={disabled}
          onChange={(event) => onAddressChange(event.target.value)}
        />
        <button type="submit" className="dsh-browser-annotator-button" disabled={disabled}>
          {t('browser.go')}
        </button>
        {annotationToggle}
      </form>
      <button
        type="button"
        className="dsh-browser-annotator-icon-button"
        aria-label={t('browser.openExternal')}
        title={t('browser.openExternal')}
        disabled={disabled || onOpenExternal === undefined}
        onClick={onOpenExternal}
      >
        {'\u2197'}
      </button>
    </div>
  )
}
