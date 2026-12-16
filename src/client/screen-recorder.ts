import type { WebviewElement } from './dsh-types'

export const MAX_RECORDING_MS = 30_000
export const RECORDING_FPS = 4
const MAX_RECORDING_WIDTH = 1280

export interface ScreenRecordingClip {
  blob: Blob
  mimeType: string
  durationMs: number
  bytes: number
  width: number
  height: number
  frameCount: number
}

export interface ScreenRecordingSession {
  stop(): Promise<ScreenRecordingClip | null>
  cancel(): void
}

function chooseMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  const candidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
  for (const candidate of candidates) {
    if (typeof MediaRecorder.isTypeSupported !== 'function' || MediaRecorder.isTypeSupported(candidate)) {
      return candidate
    }
  }
  return ''
}

async function decodePngDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  if (!dataUrl.startsWith('data:image/png;base64,')) {
    throw new Error('The viewport capture was not a PNG image.')
  }
  const image = new Image()
  image.src = dataUrl
  if (typeof image.decode === 'function') {
    await image.decode()
  } else {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('The viewport capture could not be decoded.'))
    })
  }
  if (image.naturalWidth === 0 || image.naturalHeight === 0) {
    throw new Error('The viewport capture was empty.')
  }
  return image
}

function evenSize(value: number): number {
  return Math.max(2, Math.floor(value / 2) * 2)
}

/**
 * Record the visible Browser page viewport into a short WebM clip.
 *
 * Frames come from the Electron webview's capturePage(), so the clip shows the
 * page with any in-page annotations and never includes the host chat or the
 * floating controls. Capture is deliberately slow and bounded: the clip is a
 * feedback aid, not a full-rate screen recorder.
 */
export async function startScreenRecording(view: WebviewElement): Promise<ScreenRecordingSession> {
  if (
    typeof MediaRecorder === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    throw new Error('Screen recording is not supported in this Browser.')
  }
  const mimeType = chooseMimeType()
  if (mimeType === '') throw new Error('This Browser cannot encode a screen recording.')

  const first = await view.capturePage()
  const firstImage = await decodePngDataUrl(first.toDataURL())
  const scale = Math.min(1, MAX_RECORDING_WIDTH / Math.max(1, firstImage.naturalWidth))
  const width = evenSize(firstImage.naturalWidth * scale)
  const height = evenSize(firstImage.naturalHeight * scale)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (context === null || typeof canvas.captureStream !== 'function') {
    throw new Error('Screen recording is not supported in this Browser.')
  }
  context.drawImage(firstImage, 0, 0, width, height)
  const stream = canvas.captureStream(RECORDING_FPS)
  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1_500_000 })
  } catch {
    stream.getTracks().forEach((track) => track.stop())
    throw new Error('This Browser cannot encode a screen recording.')
  }

  const chunks: Blob[] = []
  let recorderError: unknown = null
  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  })
  recorder.addEventListener('error', (event) => {
    recorderError = (event as Event & { error?: unknown }).error ?? new Error('Screen recording failed.')
  })
  try {
    await new Promise<void>((resolve, reject) => {
      const onStart = (): void => {
        cleanup()
        resolve()
      }
      const onError = (): void => {
        cleanup()
        reject(recorderError ?? new Error('Screen recording failed.'))
      }
      const cleanup = (): void => {
        recorder.removeEventListener('start', onStart)
        recorder.removeEventListener('error', onError)
      }
      recorder.addEventListener('start', onStart)
      recorder.addEventListener('error', onError)
      try {
        recorder.start(250)
      } catch {
        cleanup()
        reject(new Error('Screen recording could not start.'))
      }
    })
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop())
    throw error
  }

  const startedAt = performance.now()
  let frameCount = 1
  let stopped = false
  let cancelled = false
  let captureBusy: Promise<void> | null = null
  let timer: number | undefined
  let stopPromise: Promise<ScreenRecordingClip | null> | null = null

  const captureOne = async (): Promise<void> => {
    if (stopped) return
    try {
      const nativeImage = await view.capturePage()
      const image = await decodePngDataUrl(nativeImage.toDataURL())
      if (stopped) return
      context.drawImage(image, 0, 0, width, height)
      frameCount += 1
    } catch {
      // A transient capture miss just repeats the last drawn frame.
    }
  }

  timer = window.setInterval(() => {
    if (stopped || captureBusy !== null) return
    captureBusy = captureOne().finally(() => {
      captureBusy = null
    })
  }, Math.round(1000 / RECORDING_FPS))

  const finalize = (discard: boolean): Promise<ScreenRecordingClip | null> => {
    if (discard) cancelled = true
    if (stopPromise !== null) return stopPromise
    stopPromise = (async (): Promise<ScreenRecordingClip | null> => {
      stopped = true
      if (timer !== undefined) window.clearInterval(timer)
      if (captureBusy !== null) await captureBusy.catch(() => undefined)
      if (recorder.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          const done = (): void => {
            recorder.removeEventListener('stop', done)
            resolve()
          }
          recorder.addEventListener('stop', done)
          try {
            recorder.stop()
          } catch {
            done()
          }
        })
      }
      stream.getTracks().forEach((track) => track.stop())
      if (cancelled) return null
      if (recorderError !== null) throw recorderError
      if (chunks.length === 0) return null
      const blob = new Blob(chunks, { type: mimeType })
      if (blob.size === 0) return null
      return {
        blob,
        mimeType: blob.type === '' ? mimeType : blob.type,
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
        bytes: blob.size,
        width,
        height,
        frameCount,
      }
    })()
    return stopPromise
  }

  return {
    stop: () => finalize(false),
    cancel: () => {
      void finalize(true)
    },
  }
}
