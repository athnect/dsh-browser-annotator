import * as React from 'react'
import { STYLES } from './styles'
import type { Translate, UseTabInfo } from './dsh-types'

export interface LegacyAnnotatorNoticeProps {
  t: Translate
  useTabInfo: UseTabInfo
}

export function LegacyAnnotatorNotice({ t, useTabInfo }: LegacyAnnotatorNoticeProps): React.ReactElement {
  const { tab } = useTabInfo()
  const openBrowser = (): void => {
    try {
      tab.actions?.openTab?.('browser', { revealIfOpened: false })
    } catch {
      // The sidebar may have moved on.
    }
    try {
      tab.actions?.close?.()
    } catch {
      // Closing is best-effort.
    }
  }
  const closeTab = (): void => {
    try {
      tab.actions?.close?.()
    } catch {
      // Closing is best-effort.
    }
  }
  return (
    <div className="dsh-browser-annotator-root">
      <style>{STYLES}</style>
      <div className="dsh-browser-annotator-legacy">
        <p className="dsh-browser-annotator-legacy__title">{t('legacy.title')}</p>
        <p className="dsh-browser-annotator-legacy__body">{t('legacy.body')}</p>
        <div className="dsh-browser-annotator-legacy__actions">
          <button type="button" className="dsh-browser-annotator-button" onClick={openBrowser}>
            {t('legacy.openBrowser')}
          </button>
          <button type="button" className="dsh-browser-annotator-button" onClick={closeTab}>
            {t('legacy.close')}
          </button>
        </div>
      </div>
    </div>
  )
}
