import type { WeatherPreset } from '../sql/types'
import { WEATHER_PRESETS } from './weather'

export interface PostcardOptions {
  aspect: '9:16' | '16:9'
  title: string
  author: string
  weather: WeatherPreset
  altitude: number
  shareUrl?: string
}

/**
 * Render a high-resolution editorial postcard PNG directly from the live WebGL canvas.
 * Calls `renderNow()` synchronously right before compositing so the backbuffer is fresh.
 */
export function renderPostcardDataUrl(
  sourceCanvas: HTMLCanvasElement,
  renderNow: () => void,
  opts: PostcardOptions,
): string {
  renderNow()

  const W = opts.aspect === '9:16' ? 1080 : 1920
  const H = opts.aspect === '9:16' ? 1920 : 1080
  const out = document.createElement('canvas')
  out.width = W
  out.height = H
  const g = out.getContext('2d')!

  // Center-crop source canvas onto target aspect ratio
  const sw = sourceCanvas.width
  const sh = sourceCanvas.height
  const srcAspect = sw / sh
  const dstAspect = W / H

  let sx = 0
  let sy = 0
  let cropW = sw
  let cropH = sh
  if (srcAspect > dstAspect) {
    cropW = sh * dstAspect
    sx = (sw - cropW) / 2
  } else {
    cropH = sw / dstAspect
    sy = (sh - cropH) / 2
  }
  g.drawImage(sourceCanvas, sx, sy, cropW, cropH, 0, 0, W, H)

  // Subtle top & bottom editorial vignette for crisp legibility
  const topGrad = g.createLinearGradient(0, 0, 0, H * 0.24)
  topGrad.addColorStop(0, 'rgba(6, 10, 20, 0.72)')
  topGrad.addColorStop(1, 'rgba(6, 10, 20, 0)')
  g.fillStyle = topGrad
  g.fillRect(0, 0, W, H * 0.24)

  const botGrad = g.createLinearGradient(0, H * 0.68, 0, H)
  botGrad.addColorStop(0, 'rgba(6, 10, 20, 0)')
  botGrad.addColorStop(0.55, 'rgba(6, 10, 20, 0.58)')
  botGrad.addColorStop(1, 'rgba(6, 10, 20, 0.9)')
  g.fillStyle = botGrad
  g.fillRect(0, H * 0.68, W, H * 0.32)

  // Delicate gold frame
  const pad = Math.round(Math.min(W, H) * 0.042)
  g.strokeStyle = 'rgba(242, 194, 123, 0.42)'
  g.lineWidth = 2
  g.strokeRect(pad, pad, W - pad * 2, H - pad * 2)

  const weatherMeta = WEATHER_PRESETS[opts.weather] ?? WEATHER_PRESETS.moonlit

  // Header brand stamp
  g.fillStyle = '#f2c27b'
  g.font = `500 ${Math.round(W * 0.022)}px "Geist Mono", ui-monospace, monospace`
  g.fillText('CASTLE ABOVE CLOUDS', pad + 34, pad + 62)

  g.fillStyle = 'rgba(236, 230, 218, 0.72)'
  g.textAlign = 'right'
  g.fillText(`${weatherMeta.label.toUpperCase()} · ${opts.altitude} M`, W - pad - 34, pad + 62)

  // Bottom title + creator
  g.textAlign = 'left'
  g.fillStyle = '#f5efe3'
  const titleSize = opts.aspect === '9:16' ? 68 : 74
  g.font = `500 ${titleSize}px "Fraunces", Georgia, serif`
  g.fillText(opts.title.slice(0, 34), pad + 34, H - pad - 96)

  g.fillStyle = '#f2c27b'
  g.font = `400 ${Math.round(titleSize * 0.34)}px "Geist Mono", ui-monospace, monospace`
  g.fillText(`BUILT BY ${opts.author.toUpperCase()}`, pad + 34, H - pad - 42)

  if (opts.shareUrl) {
    g.textAlign = 'right'
    g.fillStyle = 'rgba(236, 230, 218, 0.75)'
    g.font = `400 ${Math.round(titleSize * 0.28)}px "Geist Mono", ui-monospace, monospace`
    g.fillText(opts.shareUrl.replace(/^https?:\/\//, ''), W - pad - 34, H - pad - 42)
  }

  return out.toDataURL('image/png')
}

export function renderThumbnailDataUrl(
  sourceCanvas: HTMLCanvasElement,
  renderNow: () => void,
): string {
  renderNow()
  const out = document.createElement('canvas')
  out.width = 480
  out.height = 270
  const g = out.getContext('2d')!
  const sw = sourceCanvas.width
  const sh = sourceCanvas.height
  const srcAspect = sw / sh
  const dstAspect = 16 / 9
  let sx = 0
  let sy = 0
  let cropW = sw
  let cropH = sh
  if (srcAspect > dstAspect) {
    cropW = sh * dstAspect
    sx = (sw - cropW) / 2
  } else {
    cropH = sw / dstAspect
    sy = (sh - cropH) / 2
  }
  g.drawImage(sourceCanvas, sx, sy, cropW, cropH, 0, 0, out.width, out.height)
  return out.toDataURL('image/jpeg', 0.78)
}

export function triggerDownload(url: string, filename: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export async function recordCanvasReel(
  canvas: HTMLCanvasElement,
  durationMs: number,
  onProgress?: (ratio: number) => void,
): Promise<Blob> {
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
    throw new Error('เบราว์เซอร์นี้ไม่รองรับการอัดวิดีโอจาก Canvas (แนะนำ Chrome / Edge / Firefox)')
  }
  const stream = canvas.captureStream(30)
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm'

  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_500_000 })
  const chunks: BlobPart[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data)
  }

  const started = performance.now()
  const timer = setInterval(() => {
    onProgress?.(Math.min(1, (performance.now() - started) / durationMs))
  }, 100)

  return new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => {
      clearInterval(timer)
      reject(new Error('เกิดข้อผิดพลาดระหว่างอัดวิดีโอ'))
    }
    recorder.onstop = () => {
      clearInterval(timer)
      onProgress?.(1)
      stream.getTracks().forEach((t) => t.stop())
      resolve(new Blob(chunks, { type: mimeType }))
    }
    recorder.start(250)
    setTimeout(() => {
      if (recorder.state !== 'inactive') recorder.stop()
    }, durationMs)
  })
}
