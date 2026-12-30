import {useEffect, useState} from 'react'
import {callState} from '../call'
import {parseInvite, type Invite} from '../invite'
import {chosenName, convTitle, onlineUsers, state, unreadCount} from '../net'
import type {Conversation} from '../types'
import {Avatar, formatDay, formatTime, IconButton, Toast, useStore} from './bits'
import {CallView, Ringing} from './CallView'
import {Chat} from './Chat'
import {AskName, Details, Join, NewChat, Scan, Settings, ShowInvite} from './dialogs'

type Open = 'new' | 'scan' | 'settings' | 'invite' | 'details' | null

const preview = (conv: Conversation) => {
  const msg = state.msgs.get(conv.id)?.at(-1)
  if (!msg) return 'No messages yet'
  const body = msg.text ?? msg.file?.name ?? ''
  return msg.from === 'me' && !msg.event ? `You: ${body}` : body
}

export const App = () => {
  useStore()
  const [openId, setOpenId] = useState<string>()
  const [dialog, setDialog] = useState<Open>(null)
  const [invite, setInvite] = useState<Invite>()
  const [skipName, setSkipName] = useState(false)
  const conv = openId ? state.convs.get(openId) : undefined

  // An open chat is a history entry, so the phone's back button closes it.
  const show = (id: string) => {
    if (openId) history.replaceState({chat: id}, '')
    else history.pushState({chat: id}, '')
    setOpenId(id)
  }
  const leave = () => (history.state?.chat ? history.back() : setOpenId(undefined))

  useEffect(() => {
    const clean = () => history.replaceState(null, '', location.pathname + location.search)
    const readHash = () => {
      const next = parseInvite(location.hash)
      clean() // keep the key out of the address bar
      if (next) setInvite(next)
    }
    const onPop = (event: PopStateEvent) => setOpenId(event.state?.chat)
    readHash()
    addEventListener('hashchange', readHash)
    addEventListener('popstate', onPop)
    return () => {
      removeEventListener('hashchange', readHash)
      removeEventListener('popstate', onPop)
    }
  }, [])

  if (!state.ready) return null

  const close = () => setDialog(null)
  const go = (next: Conversation, then: Open = null) => {
    setInvite(undefined)
    setDialog(then)
    show(next.id)
  }
  const found = (next: Invite) => {
    setDialog(null)
    const existing = state.convs.get(next.id)
    if (existing) go(existing)
    else setInvite(next)
  }

  const last = (item: Conversation) => state.msgs.get(item.id)?.at(-1)?.ts ?? item.createdAt
  const convs = [...state.convs.values()].sort((a, b) => last(b) - last(a))

  return (
    <div className="app" data-open={!!conv}>
      <aside>
        <header className="bar">
          <h1>Chats</h1>
          <IconButton icon="scan" label="Join with a code" onClick={() => setDialog('scan')} />
          <IconButton icon="gear" label="Settings" onClick={() => setDialog('settings')} />
          <IconButton icon="plus" label="New chat" className="send" onClick={() => setDialog('new')} />
        </header>
        {convs.length ? (
          <ul className="chats">
            {convs.map(item => {
              const title = convTitle(item)
              const unread = unreadCount(item)
              const ts = last(item)
              const day = formatDay(ts)
              return (
                <li key={item.id}>
                  <button onClick={() => show(item.id)} aria-current={item.id === openId}>
                    <Avatar name={title} id={item.id} online={!!onlineUsers(item.id).length} />
                    <span className="summary">
                      <b>{title}</b>
                      <small>{preview(item)}</small>
                    </span>
                    <span className="side">
                      <small>{day === 'Today' ? formatTime(ts) : day}</small>
                      {unread > 0 && <i className="unread" aria-label={`${unread} unread`}>{unread}</i>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="empty">
            <p>Start a chat and show the QR code to someone, or scan theirs. No account needed.</p>
            <button className="primary" onClick={() => setDialog('new')}>New chat</button>
            <button onClick={() => setDialog('scan')}>Join with a code</button>
            <a className="home" href="../tools/">More free tools</a>
          </div>
        )}
      </aside>

      <main>
        {conv ? (
          <Chat
            key={conv.id}
            conv={conv}
            onBack={leave}
            onInvite={() => setDialog('invite')}
            onDetails={() => setDialog('details')}
          />
        ) : (
          <p className="empty">Choose a chat to open it here.</p>
        )}
      </main>

      {callState.active && <CallView key={callState.active.convId} />}
      {callState.ringing && <Ringing
          onAnswer={id => {
            setDialog(null)
            show(id)
          }}
        />}

      {dialog === 'new' && (
        <NewChat onClose={close} onCreated={next => go(next, 'invite')} onScan={() => setDialog('scan')} />
      )}
      {dialog === 'scan' && <Scan onClose={close} onFound={found} />}
      {dialog === 'settings' && <Settings onClose={close} />}
      {dialog === 'invite' && conv && <ShowInvite conv={conv} onClose={close} />}
      {dialog === 'details' && conv && (
        <Details
          conv={conv}
          onClose={close}
          onInvite={() => setDialog('invite')}
          onDeleted={() => {
            close()
            leave()
          }}
        />
      )}
      {/* Chats made before the app asked for a name. */}
      {!skipName && !dialog && !invite && !callState.ringing && !callState.active && convs.length > 0 && !chosenName() && (
        <AskName onClose={() => setSkipName(true)} onDone={() => setSkipName(true)} />
      )}
      {invite && <Join invite={invite} onClose={() => setInvite(undefined)} onJoined={next => go(next)} />}
      <Toast />
    </div>
  )
}
