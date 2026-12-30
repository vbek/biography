import {publicUrl} from './config'
import type {Conversation} from './types'

export type Invite = Pick<Conversation, 'id' | 'secret' | 'kind' | 'title'>

const randomKey = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
}

export const createInvite = (
  kind: Conversation['kind'],
  title: string
): Invite => ({id: randomKey(), secret: randomKey(), kind, title})

/**
 * The room id and key sit after the '#'. Browsers never send that part to the
 * web host, so the site serving the app cannot see who is invited where.
 */
export const inviteUrl = ({id, secret, kind, title}: Invite) =>
  `${publicUrl()}#/join/${kind === 'group' ? 'g' : 'd'}${id}${secret}` +
  (kind === 'group' && title ? `/${encodeURIComponent(title)}` : '')

export const parseInvite = (text: string): Invite | null => {
  const match = text.match(
    /join\/([dg])([\w-]{22})([\w-]{22})(?:\/([^\s/?#]*))?(?:$|[\s?#/])/
  )
  if (!match) return null
  let title = ''
  try {
    title = decodeURIComponent(match[4] ?? '').slice(0, 60)
  } catch {
    // A damaged name does not matter; the keys are what count.
  }
  const kind = match[1] === 'g' ? 'group' : 'direct'
  return {id: match[2], secret: match[3], kind, title}
}
