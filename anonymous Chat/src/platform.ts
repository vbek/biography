import {APP_NAME} from './config'

const safeName = (name: string) =>
  name.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '_') || 'file'

/** Puts a file on the device. Resolves to a line telling the user where. */
export const saveToDevice = async (blob: Blob, name: string): Promise<string> => {
  const file = safeName(name)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = file
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return 'Saved to your downloads'
}

/** Returns false when sharing is unavailable and the caller should copy. */
export const shareInvite = async (url: string, qr?: Blob): Promise<boolean> => {
  const text = `Chat with me on ${APP_NAME}`
  try {
    if (!navigator.share) return false
    const files = qr && [new File([qr], 'invite-qr.png', {type: 'image/png'})]
    if (files && !navigator.canShare?.({files})) return false
    await navigator.share(files ? {files} : {title: APP_NAME, text, url})
    return true
  } catch (err) {
    // Closing the share sheet is not a failure.
    return (err as Error).name === 'AbortError'
  }
}

/** Draws a small preview of a photo or video. */
export const makeThumb = async (file: Blob): Promise<string | undefined> => {
  const url = URL.createObjectURL(file)
  try {
    let source: CanvasImageSource
    let width: number
    let height: number
    if (file.type.startsWith('image/')) {
      const img = new Image()
      img.src = url
      await img.decode()
      ;[source, width, height] = [img, img.naturalWidth, img.naturalHeight]
    } else if (file.type.startsWith('video/')) {
      const video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.preload = 'auto'
      video.src = url
      await new Promise((resolve, reject) => {
        video.onseeked = resolve
        video.onerror = reject
        video.onloadeddata = () => {
          video.currentTime = Math.min(0.5, (video.duration || 1) / 2)
        }
        setTimeout(reject, 5000)
      })
      ;[source, width, height] = [video, video.videoWidth, video.videoHeight]
    } else return undefined
    const scale = Math.min(1, 240 / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height)
    const thumb = canvas.toDataURL('image/jpeg', 0.6)
    return thumb.length < 40_000 ? thumb : undefined
  } catch {
    return undefined // e.g. HEIC outside Safari: sent without a preview
  } finally {
    URL.revokeObjectURL(url)
  }
}
