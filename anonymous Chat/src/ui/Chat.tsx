import {useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent} from 'react'
import {callMembers, callState, joinCall} from '../call'
import {MAX_TEXT} from '../config'
import {
  convTitle,
  deleteMessage,
  download,
  loadUrl,
  markRead,
  memberName,
  personName,
  onlineUsers,
  saveFile,
  sendFiles,
  sendText,
  state
} from '../net'
import type {Conversation, Message} from '../types'
import {Avatar, Dialog, formatDay, formatSize, formatTime, Icon, IconButton, toast} from './bits'

const Linked = ({text}: {text: string}) => (
  <p className="text">
    {text.split(/(https?:\/\/[^\s<>"]+)/).map((part, i) =>
      i % 2 ? (
        <a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a>
      ) : (
        part
      )
    )}
  </p>
)

const save = (msg: Message) =>
  saveFile(msg).then(toast, err => toast((err as Error).message || 'Could not save the file'))

const FileCard = ({msg, onView}: {msg: Message; onView: () => void}) => {
  const file = msg.file!
  const url = state.urls.get(msg.id)
  const transfer = state.transfers.get(msg.id)
  const kind = file.mime.split('/')[0]
  const visual = kind === 'image' || kind === 'video'
  useEffect(() => void loadUrl(msg), [msg])

  const status =
    transfer?.status === 'active'
      ? `${Math.round(transfer.progress * 100)}% of ${formatSize(file.size)}`
      : transfer?.status === 'waiting'
        ? `Continues when ${personName(msg.convId, msg.from)} is back`
        : transfer?.status === 'failed'
          ? 'Could not download. Tap to try again'
          : formatSize(file.size)

  return (
    <div className="file">
      {visual && url && kind === 'image' && (
        <button className="media" onClick={onView} aria-label={`View ${file.name}`}>
          <img src={url} alt={file.name} onError={event => (event.currentTarget.hidden = true)} />
        </button>
      )}
      {visual && url && kind === 'video' && (
        <video className="media" src={url} poster={file.thumb} controls playsInline preload="metadata" />
      )}
      {visual && !url && file.thumb && (
        <button className="media pending" onClick={() => void download(msg)} aria-label={`Download ${file.name}`}>
          <img src={file.thumb} alt="" />
          <Icon name="down" />
        </button>
      )}
      {kind === 'audio' && url && <audio src={url} controls />}
      <div className="file-row">
        <Icon name="file" />
        <span className="file-name">
          <b>{file.name}</b>
          <small>{status}{msg.saved && ' · Saved'}</small>
        </span>
        {url ? (
          <button className="small" onClick={() => void save(msg)}>
            Save
          </button>
        ) : (
          msg.from !== 'me' &&
          transfer?.status !== 'active' && (
            <button className="small" onClick={() => void download(msg)}>
              Download
            </button>
          )
        )}
      </div>
      {transfer && <progress value={transfer.progress} aria-label="Download progress" />}
    </div>
  )
}

const Item = ({msg, showName, onView}: {msg: Message; showName: boolean; onView: () => void}) => {
  const [asking, setAsking] = useState(false)
  if (msg.event) return <li className="event">{msg.text} · {formatTime(msg.ts)}</li>
  const mine = msg.from === 'me'
  const got = msg.delivered.length
  const status = !msg.to.length || !got
    ? 'Waiting'
    : got < msg.to.length
      ? `Delivered to ${got} of ${msg.to.length}`
      : 'Delivered'
  return (
    <li className="msg" data-mine={mine}>
      <div className="bubble">
        {showName && <b className="author">{memberName(msg.convId, msg.from)}</b>}
        {msg.file ? <FileCard msg={msg} onView={onView} /> : <Linked text={msg.text ?? ''} />}
        <button className="meta" onClick={() => setAsking(!asking)} aria-expanded={asking}>
          {formatTime(msg.ts)}{mine && ` · ${status}`}
        </button>
      </div>
      {asking && (
        <div className="msg-actions">
          {msg.text && (
            <button
              className="small"
              onClick={() =>
                navigator.clipboard.writeText(msg.text!).then(() => {
                  toast('Copied')
                  setAsking(false)
                }, () => toast('Could not copy'))
              }
            >
              Copy
            </button>
          )}
          <button className="small danger" onClick={() => void deleteMessage(msg)}>
            Delete for me
          </button>
        </div>
      )}
    </li>
  )
}

export const Chat = ({
  conv,
  onBack,
  onInvite,
  onDetails
}: {
  conv: Conversation
  onBack: () => void
  onInvite: () => void
  onDetails: () => void
}) => {
  const [text, setText] = useState('')
  const [dragging, setDragging] = useState(false)
  const [viewing, setViewing] = useState<Message>()
  const list = useRef<HTMLOListElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const pinned = useRef(true)
  const msgs = state.msgs.get(conv.id) ?? []
  const online = onlineUsers(conv.id)
  const problem = state.sessions.get(conv.id)?.problem
  const inCall = callMembers(conv.id)
  const title = convTitle(conv)
  const known = Object.keys(conv.members).length

  useEffect(() => {
    const read = () => !document.hidden && markRead(conv.id)
    read()
    document.addEventListener('visibilitychange', read)
    return () => document.removeEventListener('visibilitychange', read)
  }, [conv.id, msgs.length])

  // Stay at the newest message, unless the reader scrolled up.
  useLayoutEffect(() => {
    const el = list.current!
    const settle = () => {
      if (pinned.current) el.scrollTop = el.scrollHeight
    }
    settle()
    const watcher = new ResizeObserver(settle)
    watcher.observe(el)
    for (const child of el.children) watcher.observe(child)
    return () => watcher.disconnect()
  }, [msgs.length])

  useLayoutEffect(() => {
    const el = input.current!
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [text])

  const submit = () => {
    if (!text.trim()) return
    pinned.current = true
    void sendText(conv, text.trim())
    setText('')
    input.current?.focus()
  }
  const attach = async (files: Iterable<File>) => {
    pinned.current = true
    if (!(await sendFiles(conv, files))) {
      toast('Too big to keep on this device. Stay in the app until it is delivered.')
    }
  }
  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    void attach([...event.dataTransfer.files])
  }
  const paste = (event: ClipboardEvent) => {
    if (!event.clipboardData.files.length) return
    event.preventDefault()
    void attach([...event.clipboardData.files])
  }

  const status = online.length
    ? conv.kind === 'direct' ? 'Online' : `${online.length} online`
    : known ? 'Offline' : 'Nobody has joined yet'

  return (
    <section
      className="chat"
      onDragOver={event => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={event => event.currentTarget === event.target && setDragging(false)}
      onDrop={drop}
    >
      <header className="bar">
        <IconButton icon="back" label="Back to chats" className="only-narrow" onClick={onBack} />
        <button className="who" onClick={onDetails} aria-label={`Details of ${title}`}>
          <Avatar name={title} id={conv.id} online={!!online.length} />
          <span>
            <b>{title}</b>
            <small>{status}</small>
          </span>
        </button>
        <IconButton icon="phone" label="Voice call" disabled={!online.length || !!callState.active || callState.starting} onClick={() => void joinCall(conv.id, false)} />
        <IconButton icon="video" label="Video call" disabled={!online.length || !!callState.active || callState.starting} onClick={() => void joinCall(conv.id, true)} />
        <IconButton icon="qr" label="Show invite code" onClick={onInvite} />
      </header>

      {!callState.active && inCall.length > 0 && callState.ringing?.convId !== conv.id && (
        <div className="banner call-banner">
          <span>{inCall.map(([id]) => personName(conv.id, id)).join(', ')} on a call</span>
          <button className="small" onClick={() => void joinCall(conv.id, false)}>Join with voice</button>
          <button className="small" onClick={() => void joinCall(conv.id, true)}>Join with video</button>
        </div>
      )}
      {callState.starting && (
        <div className="banner" role="status">
          Starting the call. If your device asks, allow the microphone and camera.
        </div>
      )}
      {callState.error && <div className="banner" role="alert">{callState.error}</div>}
      {problem === 'full' && (
        <div className="banner" role="alert">This chat already has two people. Ask for a new code.</div>
      )}
      {problem === 'blocked' && (
        <div className="banner" role="alert">
          Found the other person, but a network is blocking the direct connection. Try another
          Wi-Fi or mobile data.
        </div>
      )}

      <ol
        className="messages"
        ref={list}
        onScroll={event => {
          const el = event.currentTarget
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
      >
        {!msgs.length && (
          <li className="empty">
            {known ? (
              <p>Say hello, or send a photo or file.</p>
            ) : (
              <>
                <p>Share the invite code so someone can join this chat.</p>
                <button className="primary" onClick={onInvite}>Show invite code</button>
              </>
            )}
          </li>
        )}
        {msgs.flatMap((msg, i) => {
          const prev = msgs[i - 1]
          const day = formatDay(msg.ts)
          const item = (
            <Item
              key={msg.id}
              msg={msg}
              showName={conv.kind === 'group' && msg.from !== 'me' && prev?.from !== msg.from}
              onView={() => setViewing(msg)}
            />
          )
          return prev && formatDay(prev.ts) === day
            ? [item]
            : [<li key={`day-${msg.id}`} className="event">{day}</li>, item]
        })}
      </ol>

      <form
        className="composer"
        onSubmit={event => {
          event.preventDefault()
          submit()
        }}
      >
        {([['image', 'Send photos or videos', 'image/*,video/*'], ['attach', 'Send files', undefined]] as const).map(
          ([icon, label, accept]) => (
            <label key={icon} className="icon-btn" title={label}>
              <Icon name={icon} />
              <input
                type="file"
                multiple
                accept={accept}
                aria-label={label}
                onChange={event => {
                  void attach([...(event.target.files ?? [])])
                  event.target.value = ''
                }}
              />
            </label>
          )
        )}
        <textarea
          ref={input}
          rows={1}
          value={text}
          maxLength={MAX_TEXT}
          placeholder="Message"
          aria-label="Message"
          onChange={event => setText(event.target.value)}
          onPaste={paste}
          onKeyDown={event => {
            const touch = matchMedia('(pointer: coarse)').matches
            if (event.key !== 'Enter' || event.shiftKey || touch || event.nativeEvent.isComposing) return
            event.preventDefault()
            submit()
          }}
        />
        <button className="icon-btn send" aria-label="Send" disabled={!text.trim()}>
          <Icon name="send" />
        </button>
      </form>

      {dragging && <div className="drop">Drop to send</div>}
      {viewing?.file && (
        <Dialog title={viewing.file.name} className="viewer" onClose={() => setViewing(undefined)}>
          <img src={state.urls.get(viewing.id)} alt={viewing.file.name} />
          <button className="primary" onClick={() => void save(viewing)}>Save</button>
        </Dialog>
      )}
    </section>
  )
}
