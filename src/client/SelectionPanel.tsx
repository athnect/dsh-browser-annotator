import * as React from 'react'
import { LIMITS, type PendingSelection } from '../shared/contract'
import { redactSecrets } from '../shared/redact'
import type { SelectionBatch } from './selection-state'
import type { Translate } from './dsh-types'

export interface SelectionStatus {
  text: string
  tone?: 'info' | 'error' | 'success'
}

export interface SelectionPanelProps {
  batch: SelectionBatch
  currentUrl: string
  screenshotIncluded: boolean
  status?: SelectionStatus | null
  busy?: boolean
  t: Translate
  onComment(id: string, comment: string): void
  onRemove(id: string): void
  onClear(): void
  onScreenshotChange(checked: boolean): void
  onAddToPrompt?: () => void
  onSendNow?: () => void
}

interface SelectionCardProps {
  item: PendingSelection
  foreign: boolean
  busy: boolean
  t: Translate
  onComment(id: string, comment: string): void
  onRemove(id: string): void
}

function locatorHint(item: PendingSelection, t: Translate): string {
  if (item.scope === 'region') {
    return t('selections.regionSize', {
      width: Math.round(item.rect.width),
      height: Math.round(item.rect.height),
    })
  }
  const best = item.element?.locators[0]
  if (best !== undefined) return `${best.kind}: ${best.value}`
  return item.element?.tag ?? ''
}

function SelectionCard({ item, foreign, busy, t, onComment, onRemove }: SelectionCardProps): React.ReactElement {
  const commentId = `dsh-browser-annotator-comment-${item.id}`
  const hint = redactSecrets(locatorHint(item, t))
  const label = redactSecrets(item.label)
  const kind = item.scope === 'element' ? t('selections.element') : t('selections.region')
  return (
    <article className="dsh-browser-annotator-card" aria-label={t('selections.order', { order: item.order })}>
      <div className="dsh-browser-annotator-card__header">
        <span className="dsh-browser-annotator-order-badge" aria-hidden="true">
          {item.order}
        </span>
        <div className="dsh-browser-annotator-card__heading">
          <span className="dsh-browser-annotator-card__eyebrow">
            <span className="dsh-browser-annotator-card__kind">{kind}</span>
            {foreign ? <span className="dsh-browser-annotator-card__page">{t('selections.otherPage')}</span> : null}
          </span>
          <span className="dsh-browser-annotator-card__label" title={label}>
            {label}
          </span>
        </div>
        <button
          type="button"
          className="dsh-browser-annotator-card__remove"
          aria-label={`${t('selections.remove')} ${item.order}`}
          title={t('selections.remove')}
          disabled={busy}
          onClick={() => onRemove(item.id)}
        >
          {'\u00d7'}
        </button>
      </div>
      {hint !== '' ? (
        <div className="dsh-browser-annotator-card__locator" title={hint}>
          {hint}
        </div>
      ) : null}
      <label className="dsh-browser-annotator-comment-label" htmlFor={commentId}>
        {t('selections.comment')}
      </label>
      <textarea
        id={commentId}
        className="dsh-browser-annotator-comment-input"
        maxLength={LIMITS.maxCommentLength}
        placeholder={t('selections.commentPlaceholder')}
        value={item.comment}
        disabled={busy}
        onChange={(event) => onComment(item.id, event.target.value)}
      />
    </article>
  )
}

export function SelectionPanel({
  batch,
  currentUrl,
  screenshotIncluded,
  status,
  busy: busyProp,
  t,
  onComment,
  onRemove,
  onClear,
  onScreenshotChange,
  onAddToPrompt,
  onSendNow,
}: SelectionPanelProps): React.ReactElement {
  const busy = busyProp === true
  const count = batch.items.length
  const empty = count === 0
  const hasOtherPages = batch.items.some((item) => item.page.url !== currentUrl)
  const countLabel = count === 1 ? t('selections.countOne') : t('selections.countMany', { count })
  const actionsDisabled = empty || busy
  const statusClass =
    status?.tone === 'error'
      ? 'dsh-browser-annotator-panel__status dsh-browser-annotator-panel__status--error'
      : status?.tone === 'success'
        ? 'dsh-browser-annotator-panel__status dsh-browser-annotator-panel__status--success'
        : 'dsh-browser-annotator-panel__status'

  return (
    <section className="dsh-browser-annotator-panel" aria-label={t('selections.title')}>
      <div className="dsh-browser-annotator-panel__header">
        <h2 className="dsh-browser-annotator-panel__title">{t('selections.title')}</h2>
        <span className="dsh-browser-annotator-panel__count" aria-live="polite">
          {countLabel}
        </span>
        <span className="dsh-browser-annotator-panel__spacer" />
        <button
          type="button"
          className="dsh-browser-annotator-panel__clear"
          disabled={empty || busy}
          onClick={onClear}
        >
          {t('selections.clear')}
        </button>
      </div>
      {empty ? (
        <p className="dsh-browser-annotator-panel__empty">{t('selections.empty')}</p>
      ) : (
        <div className="dsh-browser-annotator-list">
          {batch.items.map((item) => (
            <SelectionCard
              key={item.id}
              item={item}
              foreign={item.page.url !== currentUrl}
              busy={busy}
              t={t}
              onComment={onComment}
              onRemove={onRemove}
            />
          ))}
        </div>
      )}
      <div className="dsh-browser-annotator-panel__footer">
        {status !== undefined && status !== null ? (
          <div className={statusClass} role="status">
            {status.text}
          </div>
        ) : null}
        <div className="dsh-browser-annotator-footer-row">
          <label className="dsh-browser-annotator-screenshot-label">
            <input
              type="checkbox"
              checked={screenshotIncluded}
              disabled={empty || busy}
              onChange={(event) => onScreenshotChange(event.target.checked)}
            />
            {t('send.screenshot')}
          </label>
          <span className="dsh-browser-annotator-footer-hint">
            {screenshotIncluded && hasOtherPages
              ? `${t('send.pageOnly')} ${t('send.screenshotHint')}`
              : t('send.screenshotHint')}
          </span>
        </div>
        <div className="dsh-browser-annotator-actions">
          <button
            type="button"
            className="dsh-browser-annotator-button"
            disabled={actionsDisabled || onAddToPrompt === undefined}
            onClick={onAddToPrompt}
          >
            {t('send.addToPrompt')}
          </button>
          <button
            type="button"
            className="dsh-browser-annotator-button dsh-browser-annotator-button--primary"
            disabled={actionsDisabled || onSendNow === undefined}
            onClick={onSendNow}
          >
            {busy ? t('send.sending') : t('send.sendNow')}
          </button>
        </div>
        <div className="dsh-browser-annotator-source-note">{t('send.localNote')}</div>
      </div>
    </section>
  )
}
