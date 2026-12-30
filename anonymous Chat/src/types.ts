export type FileInfo = {
  name: string
  size: number
  mime: string
  /** Small JPEG data URL, so a photo or video shows before it is downloaded. */
  thumb?: string
}

/** What travels between devices. */
export type WireMessage = {
  id: string
  ts: number
  text?: string
  file?: FileInfo
}

export type Message = WireMessage & {
  convId: string
  /** Verified user id of the author, or 'me'. */
  from: string
  /** Own messages: who should get it, and who confirmed it. */
  to: string[]
  delivered: string[]
  /** Received files: kept on this device. */
  saved?: boolean
  /** Local note, such as "Missed call". Never sent. */
  event?: boolean
}

export type Member = {name: string; lastSeen: number}

export type Conversation = {
  id: string
  secret: string
  kind: 'direct' | 'group'
  title: string
  createdAt: number
  members: Record<string, Member>
  readAt: number
}

export type CallPresence = {
  id: string
  startedAt: number
  audio: boolean
  video: boolean
  screen: boolean
}

export type Transfer = {
  status: 'active' | 'waiting' | 'failed'
  progress: number
}
