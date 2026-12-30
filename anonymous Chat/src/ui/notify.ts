import {APP_NAME} from '../config'
import {memberName} from '../net'
import type {Conversation, Message} from '../types'

export const canNotify = () => 'Notification' in window

/** Only reaches the user while the app is still open in the background. */
export const notify = (conv: Conversation, msg: Message) => {
  if (!canNotify() || !document.hidden || Notification.permission !== 'granted') return
  try {
    const note = new Notification(memberName(conv.id, msg.from) || APP_NAME, {
      body: msg.text ?? `Sent ${msg.file?.name}`,
      tag: conv.id
    })
    note.onclick = () => {
      window.focus()
      note.close()
    }
  } catch {
    // Chrome on Android only allows notifications from a service worker.
  }
}
