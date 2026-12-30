import jsQR from 'jsqr'
import QRCode from 'qrcode'
import {useEffect, useRef, useState, type FormEvent} from 'react'
import {createInvite, inviteUrl, parseInvite, type Invite} from '../invite'
import {
  chosenName,
  convTitle,
  deleteConv,
  onlineUsers,
  openInvite,
  renameConv,
  setName,
  state
} from '../net'
import {shareInvite} from '../platform'
import type {Conversation} from '../types'
import {Avatar, Dialog, Icon, toast} from './bits'
import {canNotify} from './notify'

type Close = {onClose: () => void}

/** Lets others see a real name in chats and calls. Blank keeps the made-up one. */
const AskName = ({onClose, onDone}: Close & {onDone: () => void}) => (
  <Dialog title="What is your name?" onClose={onClose}>
    <form
      onSubmit={async event => {
        event.preventDefault()
        await setName(String(new FormData(event.currentTarget).get('name')))
        onDone()
      }}
    >
      <label className="field">
        Your name in this app
        <input name="name" autoFocus placeholder={state.name} maxLength={40} autoComplete="nickname" />
      </label>
      <p className="note">Shown to the people you chat and call with. Leave it empty to be {state.name}.</p>
      <button className="primary">Continue</button>
    </form>
  </Dialog>
)

export const NewChat = ({
  onClose,
  onCreated,
  onScan
}: Close & {onCreated: (conv: Conversation) => void; onScan: () => void}) => {
  const [title, setTitle] = useState('')
  const [grouping, setGrouping] = useState(false)
  const [named, setNamed] = useState(!!chosenName())
  const create = async (kind: Conversation['kind']) =>
    onCreated(await openInvite(createInvite(kind, title.trim())))
  if (!named) return <AskName onClose={onClose} onDone={() => setNamed(true)} />
  return (
    <Dialog title={grouping ? 'New group' : 'New chat'} onClose={onClose}>
      {grouping ? (
        <form
          onSubmit={event => {
            event.preventDefault()
            void create('group')
          }}
        >
          <label className="field">
            Group name
            <input
              autoFocus
              value={title}
              maxLength={60}
              onChange={event => setTitle(event.target.value)}
            />
          </label>
          <button className="primary">Create group</button>
        </form>
      ) : (
        <div className="choices">
          <button onClick={() => void create('direct')}>
            <Icon name="qr" />
            <span>
              <b>Chat with one person</b>
              Show them a QR code or send a link
            </span>
          </button>
          <button onClick={() => setGrouping(true)}>
            <Icon name="people" />
            <span>
              <b>Start a group</b>
              One code that several people can join
            </span>
          </button>
          <button onClick={onScan}>
            <Icon name="scan" />
            <span>
              <b>Join with a code</b>
              Scan a QR code or paste a link
            </span>
          </button>
        </div>
      )}
    </Dialog>
  )
}

export const ShowInvite = ({conv, onClose}: Close & {conv: Conversation}) => {
  const canvas = useRef<HTMLCanvasElement>(null)
  // The title is the local name for a direct chat, so it stays out of the link.
  const url = inviteUrl(conv)
  useEffect(() => {
    void QRCode.toCanvas(canvas.current, url, {
      width: 720,
      margin: 3,
      errorCorrectionLevel: 'M',
      color: {dark: '#16202b', light: '#ffffff'}
    })
  }, [url])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast('Link copied')
    } catch {
      prompt('Copy this link', url)
    }
  }
  const shareQr = () =>
    canvas.current!.toBlob(async blob => {
      if (!blob || (await shareInvite(url, blob))) return
      const link = document.createElement('a')
      link.href = canvas.current!.toDataURL('image/png')
      link.download = 'invite-qr.png'
      link.click()
    })

  return (
    <Dialog title={conv.kind === 'group' ? 'Invite to group' : 'Invite someone'} onClose={onClose}>
      <canvas ref={canvas} className="qr" role="img" aria-label="Invite QR code" />
      <p className="note">
        {conv.kind === 'group'
          ? 'Anyone with this code can join and read what is sent from then on.'
          : 'The first person to use this code joins the chat. Share it only with them.'}{' '}
        Keep the app open until they connect.
      </p>
      <div className="row">
        <button className="primary" onClick={async () => (await shareInvite(url)) || copy()}>
          Share link
        </button>
        <button onClick={shareQr}>Share QR code</button>
        <button onClick={copy}>Copy link</button>
      </div>
    </Dialog>
  )
}

export const Scan = ({onClose, onFound}: Close & {onFound: (invite: Invite) => void}) => {
  const video = useRef<HTMLVideoElement>(null)
  const [problem, setProblem] = useState('')
  const found = useRef(onFound)
  found.current = onFound

  useEffect(() => {
    let stream: MediaStream | undefined
    let timer: ReturnType<typeof setTimeout>
    let closed = false
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', {willReadFrequently: true})!
    const look = () => {
      const source = video.current
      if (closed || !source) return
      if (source.videoWidth) {
        const scale = Math.min(1, 640 / Math.max(source.videoWidth, source.videoHeight))
        canvas.width = source.videoWidth * scale
        canvas.height = source.videoHeight * scale
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const code = jsQR(image.data, image.width, image.height)
        const invite = code && parseInvite(code.data)
        if (invite) return found.current(invite)
        if (code?.data) setProblem('That code is not an invite to this app.')
      }
      timer = setTimeout(look, 150)
    }
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}})
        if (closed) return stream.getTracks().forEach(track => track.stop())
        video.current!.srcObject = stream
        await video.current!.play()
        look()
      } catch {
        if (!closed) setProblem('The camera is not available. Paste the invite link instead.')
      }
    })()
    return () => {
      closed = true
      clearTimeout(timer)
      stream?.getTracks().forEach(track => track.stop())
    }
  }, [])

  const paste = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const text = String(new FormData(event.currentTarget).get('link'))
    const invite = parseInvite(text)
    if (invite) onFound(invite)
    else setProblem('That is not a complete invite link.')
  }

  return (
    <Dialog title="Join with a code" onClose={onClose}>
      <video ref={video} className="scanner" muted playsInline />
      {problem && <p className="problem" role="alert">{problem}</p>}
      <form className="inline" onSubmit={paste}>
        <input name="link" placeholder="Paste invite link" aria-label="Invite link" autoComplete="off" />
        <button className="primary">Join</button>
      </form>
    </Dialog>
  )
}

export const Join = ({
  invite,
  onClose,
  onJoined
}: Close & {invite: Invite; onJoined: (conv: Conversation) => void}) => {
  const [name, setLocal] = useState(chosenName)
  return (
    <Dialog title={invite.title ? `Join ${invite.title}` : 'Join chat'} onClose={onClose}>
      <form
        onSubmit={async event => {
          event.preventDefault()
          await setName(name)
          onJoined(await openInvite(invite))
        }}
      >
        <label className="field">
          Your name in this app
          <input value={name} placeholder={state.name} maxLength={40} onChange={event => setLocal(event.target.value)} />
        </label>
        <p className="note">
          Any name works. You connect directly to the other people, so their device can see
          your IP address.
        </p>
        <button className="primary">Join</button>
      </form>
    </Dialog>
  )
}

export const Settings = ({onClose}: Close) => {
  const [name, setLocal] = useState(state.name)
  const [permission, setPermission] = useState(canNotify() ? Notification.permission : 'denied')
  const [used, setUsed] = useState<string>()
  useEffect(() => {
    void navigator.storage?.estimate?.().then(({usage = 0}) => {
      setUsed(`${(usage / 1024 / 1024).toFixed(1)} MB`)
    })
  }, [])
  return (
    <Dialog title="Settings" onClose={onClose}>
      <form
        className="inline"
        onSubmit={async event => {
          event.preventDefault()
          await setName(name)
          setLocal(state.name)
          toast('Name updated')
        }}
      >
        <label className="field">
          Your name
          <input value={name} maxLength={40} onChange={event => setLocal(event.target.value)} />
        </label>
        <button className="primary">Save</button>
      </form>
      {canNotify() && permission === 'default' && (
        <button
          className="wide"
          onClick={async () => setPermission(await Notification.requestPermission())}
        >
          Turn on notifications
        </button>
      )}
      <h3>How this works</h3>
      <ul className="facts">
        <li>Messages, files and calls go directly between devices, encrypted. No server stores them.</li>
        <li>Public relays introduce devices to each other. They see your IP address, but not your name or messages.</li>
        <li>The people you chat with can see your IP address. Use a VPN if that matters to you.</li>
        <li>Both people need the app open. Unsent messages wait on your device until then.</li>
        <li>Received files disappear when you close the app unless you save them.</li>
      </ul>
      <p className="note"><a href="../tools/">More free tools by Bibek Koirala</a></p>
      {used && <p className="note">Using {used} on this device.</p>}
    </Dialog>
  )
}

export const Details = ({
  conv,
  onClose,
  onInvite,
  onDeleted
}: Close & {conv: Conversation; onInvite: () => void; onDeleted: () => void}) => {
  const [title, setTitle] = useState(conv.title)
  const [sure, setSure] = useState(false)
  const online = onlineUsers(conv.id)
  return (
    <Dialog title="Chat details" onClose={onClose}>
      <form
        className="inline"
        onSubmit={event => {
          event.preventDefault()
          renameConv(conv.id, title)
          toast('Name updated')
        }}
      >
        <label className="field">
          Chat name (only you see changes)
          <input
            value={title}
            maxLength={60}
            placeholder={convTitle(conv)}
            onChange={event => setTitle(event.target.value)}
          />
        </label>
        <button className="primary">Save</button>
      </form>
      <h3>People</h3>
      <ul className="people">
        <li>
          <Avatar name={state.name} id="me" />
          <span><b>{state.name}</b>You</span>
        </li>
        {Object.entries(conv.members).map(([id, member]) => (
          <li key={id}>
            <Avatar name={member.name} id={id} online={online.includes(id)} />
            <span>
              <b>{member.name}</b>
              ID {id.slice(0, 8)}
            </span>
          </li>
        ))}
      </ul>
      <div className="row">
        <button onClick={onInvite}>Show invite code</button>
        {sure ? (
          <button
            className="danger"
            onClick={async () => {
              onDeleted()
              await deleteConv(conv.id)
            }}
          >
            Yes, delete everything
          </button>
        ) : (
          <button className="danger" onClick={() => setSure(true)}>Delete chat</button>
        )}
      </div>
      {sure && (
        <p className="problem" role="alert">
          This removes the messages and files of this chat from this device.
        </p>
      )}
    </Dialog>
  )
}
