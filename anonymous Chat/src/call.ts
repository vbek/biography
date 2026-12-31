import {RING_MS} from './config'
import {
  addEvent,
  emit,
  personName,
  onlineUsers,
  state,
  type Session
} from './net'
import type {CallPresence} from './types'

type Remote = {camera?: MediaStream; screen?: MediaStream}

type ActiveCall = {
  id: string
  convId: string
  startedAt: number
  /** When the first other person was on the call. */
  connectedAt?: number
  stream: MediaStream
  screen?: MediaStream
  audioOn: boolean
  /** The device cut the microphone off, e.g. for a phone call. */
  micBlocked?: boolean
  videoOn: boolean
  facing: 'user' | 'environment'
  notice?: string
}

type Ringing = {convId: string; callId: string; userId: string; video: boolean}

export const callState: {
  active: ActiveCall | null
  ringing: Ringing | null
  starting: boolean
  error: string
  /** By conversation, then user. */
  remotes: Map<string, Map<string, Remote>>
} = {active: null, ringing: null, starting: false, error: '', remotes: new Map()}

/** Peers (devices, not users) already sent each of our streams. */
const sent = new Map<MediaStream, Set<string>>()
/** Our own user id in each conversation. */
const selves = new Map<string, string>()
/** When we began waiting for a peer's media before sending ours. */
const waitingSince = new Map<string, number>()
const TURN_MS = 4000
const dismissed = new Set<string>()
let ringTimer: ReturnType<typeof setTimeout> | undefined
let answerTimer: ReturnType<typeof setTimeout> | undefined
let wakeLock: WakeLockSentinel | undefined

export const callMembers = (convId: string): [string, CallPresence][] => {
  const session = state.sessions.get(convId)
  if (!session) return []
  return onlineUsers(convId).flatMap(userId => {
    const presence = session.call.has(userId) ? session.call.get(userId) : null
    return presence ? [[userId, presence] as [string, CallPresence]] : []
  })
}

// ---------------------------------------------------------------- ringtone

let audio: AudioContext | undefined
let ringLoop: ReturnType<typeof setInterval> | undefined

const beep = () => {
  audio ??= new AudioContext()
  void audio.resume().catch(() => {})
  for (const [at, pitch] of [[0, 659], [0.18, 784], [0.36, 988]]) {
    const tone = audio.createOscillator()
    const gain = audio.createGain()
    const from = audio.currentTime + at
    tone.frequency.value = pitch
    gain.gain.setValueAtTime(0.0001, from)
    gain.gain.exponentialRampToValueAtTime(0.15, from + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, from + 0.4)
    tone.connect(gain).connect(audio.destination)
    tone.start(from)
    tone.stop(from + 0.45)
  }
  navigator.vibrate?.(300)
}

const startTone = () => {
  stopTone()
  beep()
  ringLoop = setInterval(beep, 2000)
}
const stopTone = () => {
  clearInterval(ringLoop)
  // Left running, it can disturb the sound of the call on phones.
  void audio?.suspend().catch(() => {})
}

// ---------------------------------------------------------------- incoming

const stopRinging = () => {
  clearTimeout(ringTimer)
  callState.ringing = null
  if (!callState.active || callState.active.connectedAt) stopTone()
}

const missed = (ringing: Ringing) =>
  void addEvent(
    ringing.convId,
    `Missed ${ringing.video ? 'video' : 'voice'} call from ${personName(ringing.convId, ringing.userId)}`
  )

const maybeRing = (convId: string, userId: string, call: CallPresence) => {
  const {active, ringing} = callState
  if (active || callState.starting || ringing || dismissed.has(call.id)) return
  dismissed.add(call.id) // each call rings once; later it is a "Join" bar
  callState.ringing = {convId, callId: call.id, userId, video: call.video}
  startTone()
  ringTimer = setTimeout(() => {
    if (callState.ringing) missed(callState.ringing)
    stopRinging()
    emit()
  }, RING_MS)
}

export const declineCall = () => {
  stopRinging()
  emit()
}

// ---------------------------------------------------------------- sessions

/**
 * Two devices adding media at the same moment make clashing offers, which Chrome and
 * Safari cannot settle: the connection drops, again and again. So in each pair one goes
 * first, and the other sends once that has arrived (or after a while, if it never does).
 */
const myTurn = (convId: string, peerId: string, userId: string) => {
  const self = selves.get(convId)
  if (self && self < userId) return true
  if (self && callState.remotes.get(convId)?.get(userId)?.camera) return true
  const since = waitingSince.get(peerId)
  if (since === undefined) {
    waitingSince.set(peerId, Date.now())
    setTimeout(() => syncMedia(convId), TURN_MS + 50)
    return false
  }
  return Date.now() - since >= TURN_MS
}

/** Brings our outgoing media in line with who is on the call. Safe to repeat. */
const syncMedia = (convId: string) => {
  const {active} = callState
  const session = state.sessions.get(convId)
  if (!session || active?.convId !== convId) return
  const inCall = new Set(callMembers(convId).map(([userId]) => userId))
  const peers = session.room.getPeers()
  for (const peerId of waitingSince.keys()) {
    if (!peers[peerId] || !inCall.has(peers[peerId].userId)) waitingSince.delete(peerId)
  }

  for (const [stream, targets] of sent) {
    const kind = stream === active.screen ? 'screen' : 'camera'
    for (const peerId of targets) {
      if (peers[peerId] && inCall.has(peers[peerId].userId)) continue
      targets.delete(peerId)
      if (peers[peerId]) session.room.removeStream(stream, {target: peerId})
    }
    for (const [peerId, {userId}] of Object.entries(peers)) {
      if (!inCall.has(userId) || targets.has(peerId)) continue
      if (kind === 'camera' && !myTurn(convId, peerId, userId)) continue
      targets.add(peerId)
      session.room
        .addStream(stream, {target: peerId, metadata: {kind}})
        .catch(() => targets.delete(peerId))
    }
  }

  if (inCall.size && !active.connectedAt) {
    active.connectedAt = Date.now()
    clearTimeout(answerTimer)
    stopTone()
  }
  // In a one-to-one chat, the other person hanging up ends the call.
  if (
    !inCall.size &&
    active.connectedAt &&
    state.convs.get(convId)?.kind === 'direct'
  ) {
    void endCall()
  }
}

export const attachCalls = (convId: string, session: Session) => {
  const remotes = new Map<string, Remote>()
  callState.remotes.set(convId, remotes)
  void session.room.getSelf().then(({userId}) => {
    selves.set(convId, userId)
    syncMedia(convId)
  })

  session.call.onChange((presence, {userId, self}) => {
    if (self) return
    if (presence) maybeRing(convId, userId, presence)
    else {
      remotes.delete(userId)
      const {ringing} = callState
      if (ringing?.convId === convId && !callMembers(convId).length) {
        missed(ringing)
        stopRinging()
      }
    }
    if (presence && !presence.screen) delete remotes.get(userId)?.screen
    syncMedia(convId)
    emit()
  })
  session.room.onPeerStream((stream, {userId, metadata}) => {
    const kind = (metadata as {kind?: string} | undefined)?.kind
    remotes.set(userId, {
      ...remotes.get(userId),
      [kind === 'screen' ? 'screen' : 'camera']: stream
    })
    syncMedia(convId)
    emit()
  })
  session.room.onPeerJoin(() => syncMedia(convId))
  session.room.onPeerLeave(() => syncMedia(convId))
  session.room.onUserLeave(({userId}) => {
    remotes.delete(userId)
    const {ringing} = callState
    if (ringing?.convId === convId && ringing.userId === userId) {
      missed(ringing)
      stopRinging()
    }
    syncMedia(convId)
    emit()
  })
}

export const detachCalls = (convId: string) => {
  if (callState.active?.convId === convId) void endCall()
  if (callState.ringing?.convId === convId) stopRinging()
  callState.remotes.delete(convId)
}

// ---------------------------------------------------------------- actions

const videoSettings = (facing: ActiveCall['facing']): MediaTrackConstraints => ({
  facingMode: facing,
  width: {ideal: 1280},
  height: {ideal: 720},
  frameRate: {ideal: 30, max: 30},
  // The camera's own picture, never one cropped to the size asked for.
  ...{resizeMode: {ideal: 'none'}}
})

const audioSettings: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true
}

const describe = (err: unknown, device: string) => {
  const name = (err as Error)?.name
  if (name === 'NotAllowedError') {
    return `Allow access to your ${device} in your device or browser settings, then try again.`
  }
  if (name === 'NotFoundError') return `No ${device} was found on this device.`
  if (name === 'NotReadableError') return `Your ${device} is in use by another app.`
  return `Could not start your ${device}.`
}

const announce = () => {
  const {active} = callState
  if (!active) return
  void state.sessions.get(active.convId)?.call.set({
    id: active.id,
    startedAt: active.startedAt,
    audio: active.audioOn && !active.micBlocked,
    video: active.videoOn,
    screen: !!active.screen
  })
}

/** Starts a call, or joins the one already going on in this chat. */
export const joinCall = async (convId: string, video: boolean) => {
  if (callState.active || callState.starting) return
  const ongoing = callMembers(convId)[0]?.[1]
  stopRinging()
  callState.starting = true
  callState.error = ''
  emit()
  let stream: MediaStream | undefined
  try {
    if (!navigator.mediaDevices) throw new Error('needs https')
    stream = await navigator.mediaDevices.getUserMedia({
      audio: audioSettings,
      video: video && videoSettings('user')
    })
  } catch (err) {
    callState.error = navigator.mediaDevices
      ? describe(err, video ? 'camera or microphone' : 'microphone')
      : 'Calls need a secure (https) address.'
  }
  callState.starting = false
  if (!stream || !state.sessions.has(convId)) {
    stream?.getTracks().forEach(track => track.stop())
    emit()
    return
  }
  const current = ongoing ?? callMembers(convId)[0]?.[1]
  const active: ActiveCall = {
    id: current?.id ?? crypto.randomUUID(),
    convId,
    startedAt: current?.startedAt ?? Date.now(),
    stream,
    audioOn: true,
    videoOn: video,
    facing: 'user'
  }
  callState.active = active
  dismissed.add(active.id)
  sent.set(stream, new Set())
  watchMic(active)
  announce()
  if (!current) {
    startTone()
    answerTimer = setTimeout(() => {
      stopTone()
      if (state.convs.get(convId)?.kind === 'direct') void endCall()
    }, RING_MS)
  }
  syncMedia(convId)
  emit()
  wakeLock = await navigator.wakeLock?.request('screen').catch(() => undefined)
  if (callState.active !== active) void wakeLock?.release()
}

const duration = (ms: number) => {
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`
}

export const endCall = async () => {
  const {active} = callState
  if (!active) return
  callState.active = null
  clearTimeout(answerTimer)
  stopTone()
  void wakeLock?.release().catch(() => {})
  const session = state.sessions.get(active.convId)
  for (const stream of sent.keys()) {
    try {
      session?.room.removeStream(stream)
    } catch {
      // The connection is already gone.
    }
    stream.getTracks().forEach(track => track.stop())
  }
  sent.clear()
  waitingSince.clear()
  callState.remotes.get(active.convId)?.clear()
  void addEvent(
    active.convId,
    active.connectedAt
      ? `Call ended · ${duration(Date.now() - active.connectedAt)}`
      : 'Call not answered'
  )
  emit()
  await session?.call.clear()
}

const MIC_BLOCKED = 'Your microphone is being used by something else on this device.'

/** Phones take the microphone away for calls, Siri or other apps. */
const watchMic = (active: ActiveCall) => {
  const track = active.stream.getAudioTracks()[0]
  if (!track) return
  const update = () => {
    if (callState.active !== active || !active.stream.getTracks().includes(track)) return
    active.micBlocked = track.muted || track.readyState === 'ended'
    if (active.micBlocked) active.notice = MIC_BLOCKED
    else if (active.notice === MIC_BLOCKED) active.notice = undefined
    announce()
    emit()
  }
  track.onmute = track.onunmute = update
  track.onended = () => {
    update()
    void restartMic()
  }
  if (track.muted) update()
}

let restarting = false
const restartMic = async () => {
  const {active} = callState
  const old = active?.stream.getAudioTracks()[0]
  if (!active || restarting || old?.readyState !== 'ended') return
  restarting = true
  try {
    const [next] = (
      await navigator.mediaDevices.getUserMedia({audio: audioSettings})
    ).getAudioTracks()
    if (callState.active !== active) return next.stop()
    next.enabled = active.audioOn
    active.stream.removeTrack(old)
    active.stream.addTrack(next)
    active.micBlocked = false
    if (active.notice === MIC_BLOCKED) active.notice = undefined
    watchMic(active)
    announce()
    emit()
    const targets = [...(sent.get(active.stream) ?? [])]
    if (targets.length) {
      await state.sessions.get(active.convId)?.room.replaceTrack(old, next, {target: targets})
    }
  } catch {
    // Still taken: tried again when the app is reopened or the button is tapped.
  } finally {
    restarting = false
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void restartMic()
})

export const toggleAudio = () => {
  const {active} = callState
  if (!active) return
  active.audioOn = !active.audioOn
  if (active.audioOn) void restartMic()
  active.stream.getAudioTracks().forEach(track => (track.enabled = active.audioOn))
  announce()
  emit()
}

const useVideoTrack = async (active: ActiveCall, facing: ActiveCall['facing']) => {
  const room = state.sessions.get(active.convId)!.room
  const old = active.stream.getVideoTracks()[0]
  old?.stop() // phones cannot open two cameras at once
  const next = (
    await navigator.mediaDevices.getUserMedia({video: videoSettings(facing)})
  ).getVideoTracks()[0]
  if (callState.active !== active) return next.stop()
  if (old) active.stream.removeTrack(old)
  active.stream.addTrack(next)
  active.facing = facing
  const targets = [...(sent.get(active.stream) ?? [])]
  if (!targets.length) return
  if (old) await room.replaceTrack(old, next, {target: targets})
  else {
    await room.addStream(active.stream, {target: targets, metadata: {kind: 'camera'}})
  }
}

const cameraFailed = (active: ActiveCall, err: unknown) => {
  active.videoOn = false
  active.notice = describe(err, 'camera')
}

export const toggleVideo = async () => {
  const {active} = callState
  if (!active) return
  active.notice = undefined
  if (active.videoOn) {
    active.videoOn = false
    // Stopping, not muting, so the camera light really goes off.
    active.stream.getVideoTracks().forEach(track => track.stop())
  } else {
    try {
      await useVideoTrack(active, active.facing)
      active.videoOn = true
    } catch (err) {
      cameraFailed(active, err)
    }
  }
  announce()
  emit()
}

export const flipCamera = async () => {
  const {active} = callState
  if (!active?.videoOn) return
  try {
    await useVideoTrack(active, active.facing === 'user' ? 'environment' : 'user')
  } catch (err) {
    cameraFailed(active, err)
    announce()
  }
  emit()
}

export const canShareScreen = () => !!navigator.mediaDevices?.getDisplayMedia

export const toggleScreen = async () => {
  const {active} = callState
  if (!active) return
  if (active.screen) {
    const {screen} = active
    state.sessions.get(active.convId)?.room.removeStream(screen)
    screen.getTracks().forEach(track => track.stop())
    sent.delete(screen)
    active.screen = undefined
  } else {
    let screen: MediaStream
    try {
      screen = await navigator.mediaDevices.getDisplayMedia({video: true, audio: true})
    } catch {
      return // the picker was closed
    }
    if (callState.active !== active) {
      screen.getTracks().forEach(track => track.stop())
      return
    }
    active.screen = screen
    sent.set(screen, new Set())
    // Also ends when the browser's own "Stop sharing" button is used.
    screen.getVideoTracks()[0].onended = () => {
      if (active.screen === screen) void toggleScreen()
    }
    syncMedia(active.convId)
  }
  announce()
  emit()
}
