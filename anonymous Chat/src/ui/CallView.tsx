import {useEffect, useRef, useState, type CSSProperties} from 'react'
import {
  callMembers,
  callState,
  canShareScreen,
  declineCall,
  endCall,
  flipCamera,
  joinCall,
  toggleAudio,
  toggleScreen,
  toggleVideo
} from '../call'
import {convTitle, personName, state} from '../net'
import {Avatar, Icon, IconButton} from './bits'

const Tile = ({
  stream,
  name,
  id,
  showVideo,
  muted,
  self,
  mirror,
  screen
}: {
  stream?: MediaStream
  name: string
  id: string
  showVideo: boolean
  muted?: boolean
  self?: boolean
  mirror?: boolean
  screen?: boolean
}) => {
  const ref = useRef<HTMLVideoElement>(null)
  const sound = useRef<HTMLAudioElement>(null)
  const [blocked, setBlocked] = useState(false)
  const [ratio, setRatio] = useState(0)
  const track = stream?.getVideoTracks()[0]
  const audioTrack = stream?.getAudioTracks()[0]
  useEffect(() => {
    const el = ref.current!
    el.muted = true // the sound has its own player, so the picture always starts
    el.srcObject = stream ?? null
    if (stream) void el.play().catch(() => {})
  }, [stream, track])
  useEffect(() => {
    const el = sound.current
    if (!el) return
    el.srcObject = stream ?? null
    if (!stream || !audioTrack) return
    const play = () =>
      el.play().then(
        () => setBlocked(false),
        err => setBlocked((err as Error).name === 'NotAllowedError')
      )
    const resume = () => {
      if (el.paused && !document.hidden) void play()
    }
    // In a conference a phone may pause one person's sound when another's starts.
    let retries = 0
    let timer: ReturnType<typeof setTimeout>
    const onPause = () => {
      if (retries++ < 5) timer = setTimeout(resume, 300)
    }
    void play()
    el.addEventListener('pause', onPause)
    // Browsers may refuse sound until a tap, and phones pause it for other apps.
    addEventListener('pointerup', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('pause', onPause)
      removeEventListener('pointerup', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [stream, audioTrack])
  // Follows the real picture, which changes shape when a phone is turned.
  const measure = () => {
    const {videoWidth, videoHeight} = ref.current!
    if (videoWidth && videoHeight) setRatio(videoWidth / videoHeight)
  }
  return (
    <div className="tile" data-screen={screen} data-self={self}>
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        data-mirror={mirror}
        hidden={!showVideo}
        onLoadedMetadata={measure}
        onResize={measure}
        style={ratio ? ({'--ratio': ratio} as CSSProperties) : undefined}
      />
      {!self && <audio ref={sound} autoPlay />}
      {blocked && <button className="hear">Tap to hear {name}</button>}
      {!showVideo && <Avatar name={name} id={id} />}
      {/* Your own tile has no name, only the sign that you are muted. */}
      {(!self || muted) && (
        <span className="tag">
          {muted && <Icon name="micOff" />}
          {!self && name}
          {screen && ' · screen'}
          {!self && !stream && ' · connecting'}
        </span>
      )}
    </div>
  )
}

export const CallView = () => {
  const active = callState.active!
  const [small, setSmall] = useState(false)
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick(n => n + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  const conv = state.convs.get(active.convId)
  if (!conv) return null
  const members = callMembers(active.convId)
  const remotes = callState.remotes.get(active.convId)
  const seconds = active.connectedAt ? Math.floor((Date.now() - active.connectedAt) / 1000) : 0
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

  const tiles = [
    ...members.flatMap(([id, presence]) => {
      const remote = remotes?.get(id)
      const name = personName(active.convId, id)
      return [
        ...(presence.screen && remote?.screen
          ? [<Tile key={`${id}-screen`} id={id} name={name} stream={remote.screen} showVideo screen />]
          : []),
        <Tile
          key={id}
          id={id}
          name={name}
          stream={remote?.camera}
          showVideo={presence.video && !!remote?.camera}
          muted={!presence.audio}
        />
      ]
    }),
    <Tile
      key="me"
      id="me"
      name={state.name}
      stream={active.stream}
      showVideo={active.videoOn}
      muted={!active.audioOn || active.micBlocked}
      mirror={active.facing === 'user'}
      self
    />
  ]

  return (
    <section className="call" data-small={small} aria-label="Call">
      <header>
        <span>
          <b>{convTitle(conv)}</b>
          <small role="status">
            {active.notice ?? (members.length ? clock : active.connectedAt ? 'Waiting for others' : 'Calling…')}
          </small>
        </span>
        <IconButton
          icon={small ? 'screen' : 'shrink'}
          label={small ? 'Expand call' : 'Shrink call to use the chat'}
          onClick={() => setSmall(!small)}
        />
      </header>
      <div className="tiles" data-count={tiles.length}>{tiles}</div>
      <footer>
        <IconButton icon={active.audioOn ? 'mic' : 'micOff'} label={active.audioOn ? 'Mute' : 'Unmute'} aria-pressed={!active.audioOn} onClick={toggleAudio} />
        <IconButton icon={active.videoOn ? 'video' : 'videoOff'} label={active.videoOn ? 'Turn camera off' : 'Turn camera on'} aria-pressed={!active.videoOn} onClick={() => void toggleVideo()} />
        {active.videoOn && matchMedia('(pointer: coarse)').matches && (
          <IconButton icon="flip" label="Switch camera" onClick={() => void flipCamera()} />
        )}
        {canShareScreen() && (
          <IconButton icon="screen" label={active.screen ? 'Stop sharing screen' : 'Share screen'} aria-pressed={!!active.screen} onClick={() => void toggleScreen()} />
        )}
        <IconButton icon="phone" label="Leave call" className="hang-up" onClick={() => void endCall()} />
      </footer>
    </section>
  )
}

export const Ringing = ({onAnswer}: {onAnswer: (convId: string) => void}) => {
  const ringing = callState.ringing!
  const conv = state.convs.get(ringing.convId)
  const name = personName(ringing.convId, ringing.userId)
  const ref = useRef<HTMLDialogElement>(null)
  // Modal, so it can be answered even when another dialog is open.
  useEffect(() => ref.current!.showModal(), [])
  const answer = (video: boolean) => {
    onAnswer(ringing.convId)
    void joinCall(ringing.convId, video)
  }
  return (
    <dialog
      ref={ref}
      className="ringing"
      aria-label={`Incoming call from ${name}`}
      onCancel={event => {
        event.preventDefault()
        declineCall()
      }}
    >
      <Avatar name={name} id={ringing.userId} />
      <span className="who-calls">
        <b>{name}</b>
        <small>
          {ringing.video ? 'Video call' : 'Voice call'}
          {conv?.kind === 'group' && ` in ${convTitle(conv)}`}
        </small>
      </span>
      <div className="row">
        <button className="danger" onClick={declineCall}>Decline</button>
        <button onClick={() => answer(false)}>Answer with voice</button>
        <button className="primary" onClick={() => answer(true)}>Answer with video</button>
      </div>
    </dialog>
  )
}
