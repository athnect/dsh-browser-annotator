import * as React from 'react'
import { IconBrowser } from './icons'
import { getTitle, subscribe } from './title-store'
import type { UseTabInfo } from './dsh-types'

export interface BrowserTitleProps {
  sessionId: string
  useTabInfo: UseTabInfo
}

export function BrowserTitle({ sessionId, useTabInfo }: BrowserTitleProps): React.ReactElement {
  const { tab } = useTabInfo()
  const title = React.useSyncExternalStore(
    subscribe,
    () => getTitle(sessionId, tab.id),
    () => getTitle(sessionId, tab.id),
  )
  return (
    <span className="dsh-browser-annotator-title">
      <IconBrowser size={14} />
      <span>{title !== undefined && title !== '' ? title : 'Browser'}</span>
    </span>
  )
}
