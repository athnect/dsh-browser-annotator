import * as React from 'react'
import type { PickMode } from '../shared/contract'
import type { Translate } from './dsh-types'

export interface SelectionToolbarProps {
  mode: PickMode | null
  canPick: boolean
  t: Translate
  onToggle(mode: PickMode): void
  onClear(): void
}

export function SelectionToolbar({
  mode,
  canPick,
  t,
  onToggle,
  onClear,
}: SelectionToolbarProps): React.ReactElement {
  return (
    <div className="dsh-browser-annotator-toolbar" role="toolbar" aria-label={t('pick.hint')}>
      <button
        type="button"
        className="dsh-browser-annotator-button"
        data-active={mode === 'element'}
        aria-pressed={mode === 'element'}
        disabled={!canPick}
        onClick={() => onToggle('element')}
      >
        {t('pick.element')}
      </button>
      <button
        type="button"
        className="dsh-browser-annotator-button"
        data-active={mode === 'region'}
        aria-pressed={mode === 'region'}
        disabled={!canPick}
        onClick={() => onToggle('region')}
      >
        {t('pick.region')}
      </button>
      <button
        type="button"
        className="dsh-browser-annotator-button dsh-browser-annotator-button--ghost"
        disabled={mode === null}
        onClick={onClear}
      >
        {t('pick.clear')}
      </button>
      <span className="dsh-browser-annotator-toolbar__hint">
        {mode === 'element'
          ? t('pick.armedElement')
          : mode === 'region'
            ? t('pick.armedRegion')
            : canPick
              ? t('pick.hint')
              : t('browser.agentUnavailable')}
      </span>
    </div>
  )
}
