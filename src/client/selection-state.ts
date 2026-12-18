import { LIMITS, type PendingSelection, type RawSelection, type SelectionMark } from '../shared/contract'

export interface SelectionBatch {
  items: PendingSelection[]
  nextOrder: number
}

export interface AddSelectionResult {
  batch: SelectionBatch
  added: boolean
  reason?: 'limit'
}

export function emptyBatch(): SelectionBatch {
  return { items: [], nextOrder: 1 }
}

export function addSelection(
  batch: SelectionBatch,
  raw: RawSelection,
  meta: { id: string; capturedAt: string },
): AddSelectionResult {
  if (batch.items.length >= LIMITS.maxItems) {
    return { batch, added: false, reason: 'limit' }
  }
  const item: PendingSelection = {
    ...raw,
    id: meta.id,
    order: batch.nextOrder,
    capturedAt: meta.capturedAt,
    comment: '',
  }
  return {
    batch: { items: [...batch.items, item], nextOrder: batch.nextOrder + 1 },
    added: true,
  }
}

export function removeSelection(batch: SelectionBatch, id: string): SelectionBatch {
  const next = batch.items.filter((item) => item.id !== id)
  return next.length === batch.items.length ? batch : { ...batch, items: next }
}

export function setComment(batch: SelectionBatch, id: string, comment: string): SelectionBatch {
  const capped = comment.slice(0, LIMITS.maxCommentLength)
  let found = false
  const items = batch.items.map((item) => {
    if (item.id !== id) return item
    found = true
    return { ...item, comment: capped }
  })
  return found ? { ...batch, items } : batch
}

export function clearBatch(_batch: SelectionBatch): SelectionBatch {
  return emptyBatch()
}

export function marksForUrl(batch: SelectionBatch, url: string): SelectionMark[] {
  return batch.items
    .filter((item) => item.page.url === url)
    .sort((left, right) => left.order - right.order)
    .map((item) => ({
      order: item.order,
      scope: item.scope,
      rect: { ...item.documentRect },
      comment: item.comment,
    }))
}
