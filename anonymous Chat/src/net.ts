import {joinRoom, type MessageAction, type RequestAction, type Room, type UserState} from 'trystero'
import {
  APP_ID,
  AUTO_DOWNLOAD_BYTES,
  CHUNK_BYTES,
  MAX_TEXT,
  PARALLEL_CHUNKS,
  turnConfig
} from './config'
import {db} from './db'
import type {Invite} from './invite'
import {makeThumb, saveToDevice} from './platform'
import type {
  CallPresence,
  Conversation,
  Message,
  Transfer,
  WireMessage
} from './types'

type ChunkRequest = {id: string; index: number}

export type Session = {
  room: Room
  profile: UserState<{name: string}>
  call: UserState<CallPresence | null>
  msg: MessageAction<WireMessage>
  ack: MessageAction<{id: string}>
  chunk: RequestAction<ChunkRequest, Uint8Array>
  problem?: 'full' | 'blocked'
}

type Hooks = {
  onSession: (convId: string, session: Session) => void
  onSessionEnd: (convId: string) => void
  onIncoming: (conv: Conversation, msg: Message) => void
}

// ---------------------------------------------------------------- state

let version = 0
const listeners = new Set<() => void>()

export const emit = () => {
  version++
  listeners.forEach(listener => listener())
}
export const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export const getVersion = () => version

export const state = {
  ready: false,
  name: '',
  convs: new Map<string, Conversation>(),
  msgs: new Map<string, Message[]>(),
  sessions: new Map<string, Session>(),
  transfers: new Map<string, Transfer>(),
  /** Object URLs of files that are on this device right now. */
  urls: new Map<string, string>()
}

let hooks: Hooks = {onSession() {}, onSessionEnd() {}, onIncoming() {}}
export const setHooks = (next: Hooks) => (hooks = next)

/** File contents held for this visit only, unless also saved in the db. */
const blobs = new Map<string, Blob>()
const partial = new Map<string, (Blob | undefined)[]>()

const cleanName = (name: unknown) =>
  (typeof name === 'string' ? name.trim().slice(0, 40) : '') || 'Anonymous'

const FIRST = 'Quiet Amber Swift Misty Lucky Gentle Brave Silver Sunny Hidden Calm Bright'.split(' ')
const SECOND = 'Falcon Otter Panda Yak Danphe Tiger Heron Lynx Rhino Sparrow Dolphin Fox'.split(' ')

const randomName = () => {
  const pick = (list: string[]) =>
    list[crypto.getRandomValues(new Uint32Array(1))[0] % list.length]
  return `${pick(FIRST)} ${pick(SECOND)}`
}

/** The name this person typed, or '' while they still have a made-up one. */
export const chosenName = () => {
  const [first, second, ...rest] = state.name.split(' ')
  return !rest.length && FIRST.includes(first) && SECOND.includes(second) ? '' : state.name
}

// ---------------------------------------------------------------- start

export const start = async () => {
  const [name, convs, msgs] = await Promise.all([
    db.get<string>('name'),
    db.convs(),
    db.msgs()
  ])
  state.name = name ?? randomName()
  if (!name) await db.set('name', state.name)
  for (const conv of convs) {
    state.convs.set(conv.id, conv)
    state.msgs.set(conv.id, [])
  }
  for (const msg of msgs) state.msgs.get(msg.convId)?.push(msg)
  for (const list of state.msgs.values()) list.sort((a, b) => a.ts - b.ts)
  state.ready = true
  emit()
  convs.forEach(connect)
  // Ask the browser not to clear chats when it runs low on space.
  navigator.storage?.persist?.().catch(() => {})
}

export const setName = async (name: string) => {
  // Left blank: keep the current name, which may be the made-up one.
  if (name.trim()) state.name = cleanName(name)
  await db.set('name', state.name)
  for (const {profile} of state.sessions.values()) {
    void profile.set({name: state.name})
  }
  emit()
}

// ---------------------------------------------------------------- conversations

export const openInvite = async (invite: Invite): Promise<Conversation> => {
  const existing = state.convs.get(invite.id)
  if (existing) return existing
  const conv: Conversation = {
    ...invite,
    createdAt: Date.now(),
    readAt: Date.now(),
    members: {}
  }
  state.convs.set(conv.id, conv)
  state.msgs.set(conv.id, [])
  emit()
  await db.putConv(conv)
  connect(conv)
  return conv
}

export const deleteConv = async (id: string) => {
  const session = state.sessions.get(id)
  hooks.onSessionEnd(id)
  for (const msg of state.msgs.get(id) ?? []) forgetFile(msg.id)
  state.sessions.delete(id)
  state.convs.delete(id)
  state.msgs.delete(id)
  emit()
  await db.deleteConv(id)
  await session?.room.leave()
}

export const renameConv = (id: string, title: string) => {
  const conv = state.convs.get(id)
  if (!conv) return
  conv.title = title.trim().slice(0, 60)
  void db.putConv(conv)
  emit()
}

export const markRead = (id: string) => {
  const conv = state.convs.get(id)
  const last = state.msgs.get(id)?.at(-1)
  if (!conv || !last || conv.readAt >= last.ts) return
  conv.readAt = last.ts
  void db.putConv(conv)
  emit()
}

export const unreadCount = (conv: Conversation) =>
  (state.msgs.get(conv.id) ?? []).filter(m => m.from !== 'me' && m.ts > conv.readAt)
    .length

export const onlineUsers = (convId: string): string[] =>
  Object.keys(state.sessions.get(convId)?.room.getUsers() ?? {})

export const convTitle = (conv: Conversation): string => {
  if (conv.title) return conv.title
  const names = Object.values(conv.members)
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .map(member => member.name)
  if (conv.kind === 'direct') return names[0] ?? 'Waiting for someone to join'
  return names.length ? names.join(', ') : 'New group'
}

export const memberName = (convId: string, userId: string) =>
  state.convs.get(convId)?.members[userId]?.name ?? 'Anonymous'

/** In a one-to-one chat, the name you gave the chat is your name for that person. */
export const personName = (convId: string, userId: string) => {
  const conv = state.convs.get(convId)
  return (conv?.kind === 'direct' && conv.title) || memberName(convId, userId)
}

// ---------------------------------------------------------------- connection

const connect = (conv: Conversation) => {
  if (state.sessions.has(conv.id)) return
  const room = joinRoom(
    {
      appId: APP_ID,
      password: conv.secret,
      turnConfig,
      ...(conv.kind === 'direct' && {maxUsers: 2}),
      relayConfig: {warnOnRelayFailure: false}
    },
    conv.id
  )
  const session: Session = {
    room,
    profile: room.makeUserState('profile', {name: 'Anonymous'}),
    call: room.makeUserState<CallPresence>('call'),
    msg: room.makeAction<WireMessage>('msg'),
    ack: room.makeAction<{id: string}>('ack'),
    chunk: room.makeAction<ChunkRequest, Uint8Array>('chunk', {kind: 'request'})
  }
  state.sessions.set(conv.id, session)
  void session.profile.set({name: state.name})

  const touch = (userId: string) => {
    const name = session.profile.has(userId)
      ? cleanName(session.profile.get(userId).name)
      : (conv.members[userId]?.name ?? 'Anonymous')
    conv.members[userId] = {name, lastSeen: Date.now()}
    // The chat may have been deleted while this was on its way.
    if (state.convs.has(conv.id)) void db.putConv(conv)
    emit()
  }

  session.profile.onChange((_, {userId, self, removed}) => {
    if (!self && !removed) touch(userId)
  })
  room.onPeerJoin(({userId}) => {
    session.problem = undefined
    touch(userId)
    void deliverPending(conv, userId)
    resumeDownloads(conv.id, userId)
  })
  room.onUserLeave(({userId}) => touch(userId))
  room.onError(err => {
    if (Object.keys(room.getPeers()).length) return
    if (err.code === 'room-full') session.problem = 'full'
    else if (err.code === 'peer-connect-failed') session.problem = 'blocked'
    else return
    emit()
  })

  session.msg.onMessage((data, {userId}) => void receive(conv, data, userId))
  session.ack.onMessage((data, {userId}) => {
    const msg = findMessage(conv.id, data?.id)
    if (!msg || msg.from !== 'me' || msg.delivered.includes(userId)) return
    msg.delivered.push(userId)
    void db.putMsg(msg)
    emit()
  })
  session.chunk.onRequest((request, {userId}) =>
    serveChunk(conv.id, request, userId)
  )
  hooks.onSession(conv.id, session)
  emit()
}

// ---------------------------------------------------------------- messages

export const findMessage = (convId: string, id: string) =>
  state.msgs.get(convId)?.find(msg => msg.id === id)

const addMessage = async (msg: Message) => {
  const list = state.msgs.get(msg.convId)
  if (!list) return
  const after = list.findLastIndex(other => other.ts <= msg.ts)
  list.splice(after + 1, 0, msg)
  emit()
  await db.putMsg(msg)
}

export const addEvent = (convId: string, text: string) =>
  addMessage({
    id: crypto.randomUUID(),
    convId,
    ts: Date.now(),
    from: 'me',
    to: [],
    delivered: [],
    event: true,
    text
  })

const recipients = (conv: Conversation): string[] => {
  const online = onlineUsers(conv.id)
  if (conv.kind === 'group') {
    return [...new Set([...Object.keys(conv.members), ...online])]
  }
  // Someone who reinstalled the app has a new id, so only the latest counts.
  if (online.length) return online
  const latest = Object.entries(conv.members).sort(
    (a, b) => b[1].lastSeen - a[1].lastSeen
  )[0]
  return latest ? [latest[0]] : []
}

const deliver = async (convId: string, msg: Message, userId: string) => {
  const {id, ts, text, file} = msg
  const wire: WireMessage = {id, ts, ...(text && {text}), ...(file && {file})}
  // A failed send is retried when that person next connects.
  await state.sessions
    .get(convId)
    ?.msg.send(wire, {target: userId})
    .catch(() => {})
}

const deliverPending = async (conv: Conversation, userId: string) => {
  for (const msg of [...(state.msgs.get(conv.id) ?? [])]) {
    if (msg.from !== 'me' || msg.event || msg.delivered.includes(userId)) continue
    // Written before anyone had joined, or for a device that never came back: a
    // reinstall or another browser has a new id, but is the same one other person.
    const moved = conv.kind === 'direct' && !msg.delivered.length && !msg.to.includes(userId)
    if (!msg.to.length || moved) {
      msg.to = [userId]
      void db.putMsg(msg)
    }
    if (msg.to.includes(userId)) await deliver(conv.id, msg, userId)
  }
}

const sendMessage = async (
  conv: Conversation,
  content: Pick<WireMessage, 'text' | 'file'>,
  id: string = crypto.randomUUID()
) => {
  const msg: Message = {
    id,
    convId: conv.id,
    // Never earlier than what is on screen, even if the other clock is ahead.
    ts: Math.max(Date.now(), (state.msgs.get(conv.id)?.at(-1)?.ts ?? 0) + 1),
    from: 'me',
    to: recipients(conv),
    delivered: [],
    ...content
  }
  await addMessage(msg)
  const online = onlineUsers(conv.id)
  await Promise.all(
    msg.to
      .filter(userId => online.includes(userId))
      .map(userId => deliver(conv.id, msg, userId))
  )
}

export const sendText = (conv: Conversation, text: string) =>
  sendMessage(conv, {text: text.slice(0, MAX_TEXT)})

/** Returns false when a file is too big to keep for people who are offline. */
export const sendFiles = async (
  conv: Conversation,
  files: Iterable<File>
): Promise<boolean> => {
  let kept = true
  for (const file of files) {
    const id = crypto.randomUUID()
    const thumb = await makeThumb(file)
    blobs.set(id, file)
    state.urls.set(id, URL.createObjectURL(file))
    await db.putFile(id, file).catch(() => (kept = false))
    await sendMessage(
      conv,
      {
        file: {
          name: file.name.slice(0, 200) || 'file',
          size: file.size,
          mime: file.type || 'application/octet-stream',
          ...(thumb && {thumb})
        }
      },
      id
    )
  }
  return kept
}

/** Everything from another device is untrusted, so rebuild it field by field. */
const parseWire = (data: unknown): WireMessage | null => {
  const raw = data as Partial<WireMessage> | null
  if (typeof raw?.id !== 'string' || !/^[\w-]{8,64}$/.test(raw.id)) return null
  const now = Date.now()
  const ts = Number.isFinite(raw.ts) ? Math.min(raw.ts as number, now) : now
  if (raw.file) {
    const {name, size, mime, thumb} = raw.file
    if (typeof name !== 'string' || !Number.isSafeInteger(size) || size < 0) {
      return null
    }
    return {
      id: raw.id,
      ts,
      file: {
        name: name.slice(0, 200) || 'file',
        size,
        mime:
          typeof mime === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(mime)
            ? mime
            : 'application/octet-stream',
        ...(typeof thumb === 'string' &&
          thumb.length < 40_000 &&
          thumb.startsWith('data:image/jpeg;base64,') && {thumb})
      }
    }
  }
  if (typeof raw.text !== 'string' || !raw.text) return null
  return {id: raw.id, ts, text: raw.text.slice(0, MAX_TEXT)}
}

const receive = async (conv: Conversation, data: unknown, userId: string) => {
  const wire = parseWire(data)
  if (!wire || !state.convs.has(conv.id)) return
  const known = findMessage(conv.id, wire.id)
  if (!known) {
    // Ids are the storage key: never let one chat overwrite another's message.
    for (const list of state.msgs.values()) {
      if (list.some(msg => msg.id === wire.id)) return
    }
    const msg: Message = {
      ...wire,
      convId: conv.id,
      from: userId,
      to: [],
      delivered: []
    }
    await addMessage(msg)
    hooks.onIncoming(conv, msg)
    if (msg.file && msg.file.size <= AUTO_DOWNLOAD_BYTES) void download(msg)
  } else if (known.from !== userId) return
  await state.sessions
    .get(conv.id)
    ?.ack.send({id: wire.id}, {target: userId})
    .catch(() => {})
}

export const deleteMessage = async (msg: Message) => {
  const list = state.msgs.get(msg.convId)
  const at = list?.indexOf(msg) ?? -1
  if (at >= 0) list!.splice(at, 1)
  forgetFile(msg.id)
  emit()
  await db.deleteMsg(msg.id)
}

// ---------------------------------------------------------------- files

const forgetFile = (id: string) => {
  const url = state.urls.get(id)
  if (url) URL.revokeObjectURL(url)
  state.urls.delete(id)
  state.transfers.delete(id)
  blobs.delete(id)
  partial.delete(id)
}

const loadBlob = async (id: string): Promise<Blob | undefined> => {
  const blob = blobs.get(id) ?? (await db.getFile(id))
  if (blob) blobs.set(id, blob)
  return blob
}

/** Makes a file already stored on this device viewable. */
export const loadUrl = async (msg: Message) => {
  if (state.urls.has(msg.id) || (msg.from !== 'me' && !msg.saved)) return
  const blob = await loadBlob(msg.id)
  if (!blob || state.urls.has(msg.id)) return
  state.urls.set(msg.id, URL.createObjectURL(blob))
  emit()
}

const serveChunk = async (
  convId: string,
  request: ChunkRequest,
  userId: string
): Promise<Uint8Array> => {
  const msg = findMessage(convId, request?.id)
  if (msg?.from !== 'me' || !msg.file || !msg.to.includes(userId)) {
    throw new Error('not available')
  }
  const blob = await loadBlob(msg.id)
  if (!blob || !Number.isSafeInteger(request.index) || request.index < 0) {
    throw new Error('not available')
  }
  const at = request.index * CHUNK_BYTES
  return new Uint8Array(await blob.slice(at, at + CHUNK_BYTES).arrayBuffer())
}

const resumeDownloads = (convId: string, userId: string) => {
  for (const msg of state.msgs.get(convId) ?? []) {
    if (msg.from === userId && state.transfers.get(msg.id)?.status === 'waiting') {
      void download(msg)
    }
  }
}

/**
 * Pulls a file from its author in pieces. Finished pieces survive a dropped
 * connection, and the rest is fetched when the author is back.
 */
export const download = async (msg: Message): Promise<void> => {
  const session = state.sessions.get(msg.convId)
  if (!msg.file || !session || state.urls.has(msg.id)) return
  if (state.transfers.get(msg.id)?.status === 'active') return

  const {size, mime} = msg.file
  const total = Math.ceil(size / CHUNK_BYTES)
  const parts = partial.get(msg.id) ?? new Array<Blob | undefined>(total).fill(undefined)
  partial.set(msg.id, parts)
  const transfer: Transfer = {status: 'active', progress: 0}
  state.transfers.set(msg.id, transfer)
  const stillWanted = () => state.transfers.get(msg.id) === transfer
  const report = () => {
    transfer.progress = total ? parts.filter(Boolean).length / total : 1
    emit()
  }
  report()

  const missing = parts.flatMap((part, index) => (part ? [] : [index]))
  let failure: unknown
  const worker = async () => {
    while (missing.length && !failure && stillWanted()) {
      const index = missing.shift()!
      try {
        const bytes = await session.chunk.request(
          {id: msg.id, index},
          {target: msg.from, timeoutMs: 60_000}
        )
        const expected = Math.min(CHUNK_BYTES, size - index * CHUNK_BYTES)
        if (bytes?.byteLength !== expected) throw new Error('wrong size')
        // A Blob, unlike an array, can be moved out of memory by the browser.
        parts[index] = new Blob([bytes as Uint8Array<ArrayBuffer>])
        report()
      } catch (err) {
        failure = err
      }
    }
  }
  await Promise.all(Array.from({length: PARALLEL_CHUNKS}, worker))
  if (!stillWanted()) return // deleted meanwhile

  if (failure) {
    const kind = (failure as {kind?: string}).kind
    transfer.status = kind === 'disconnected' || kind === 'timeout' ? 'waiting' : 'failed'
  } else {
    const blob = new Blob(parts as Blob[], {type: mime})
    partial.delete(msg.id)
    state.transfers.delete(msg.id)
    blobs.set(msg.id, blob)
    state.urls.set(msg.id, URL.createObjectURL(blob))
  }
  emit()
}

/** Keeps a received file in the chat and hands a copy to the device. */
export const saveFile = async (msg: Message): Promise<string> => {
  const blob = await loadBlob(msg.id)
  if (!blob || !msg.file) throw new Error('This file is no longer on this device')
  if (msg.from !== 'me' && !msg.saved) {
    await db.putFile(msg.id, blob)
    msg.saved = true
    await db.putMsg(msg)
    emit()
  }
  return saveToDevice(blob, msg.file.name)
}
