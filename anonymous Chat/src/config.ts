export const APP_NAME = 'Confab'
/** Shared with the phone apps. Changing this cuts the app off from them and every existing chat. */
export const APP_ID = 'anonymous-chat/v1'

export const publicUrl = (): string => location.origin + location.pathname

const turnUrls: string = import.meta.env.VITE_TURN_URLS ?? ''

export const turnConfig = turnUrls
  ? [
      {
        urls: turnUrls.split(',').map(url => url.trim()),
        username: import.meta.env.VITE_TURN_USERNAME ?? '',
        credential: import.meta.env.VITE_TURN_CREDENTIAL ?? ''
      }
    ]
  : undefined

export const CHUNK_BYTES = 1024 * 1024
export const PARALLEL_CHUNKS = 4
/** Bigger files wait for a tap instead of downloading by themselves. */
export const AUTO_DOWNLOAD_BYTES = 20 * 1024 * 1024
export const MAX_TEXT = 20_000
export const RING_MS = 45_000
