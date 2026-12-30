import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type ReactNode
} from 'react'
import {emit, getVersion, subscribe} from '../net'

export const useStore = () => useSyncExternalStore(subscribe, getVersion)

const paths = {
  back: 'M15 5l-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z',
  scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M4 12h16',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a1 1 0 01-1 1A15 15 0 014 5a1 1 0 011-1z',
  video: 'M3 7h12v10H3zM15 11l6-4v10l-6-4z',
  videoOff: 'M3 7h12v10H3zM15 11l6-4v10l-6-4zM3 3l18 18',
  mic: 'M12 4a3 3 0 013 3v4a3 3 0 01-6 0V7a3 3 0 013-3zM5 11a7 7 0 0014 0M12 18v3',
  micOff: 'M12 4a3 3 0 013 3v4a3 3 0 01-6 0V7a3 3 0 013-3zM5 11a7 7 0 0014 0M12 18v3M3 3l18 18',
  screen: 'M3 5h18v11H3zM8 20h8M12 16v4M12 13V8M9.5 10.5L12 8l2.5 2.5',
  flip: 'M4 9a8 8 0 0114-3l2 2M20 4v4h-4M20 15a8 8 0 01-14 3l-2-2M4 20v-4h4',
  send: 'M4 12l16-8-6 16-3-7z',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01',
  attach: 'M20 11l-8.5 8.5a5 5 0 01-7-7L13 4a3.3 3.3 0 014.7 4.7L9.5 17a1.7 1.7 0 01-2.4-2.4L15 7',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  down: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M6 15v4',
  people: 'M9 11a3 3 0 100-6 3 3 0 000 6zM3 19a6 6 0 0112 0M16 5a3 3 0 010 6M18 14a6 6 0 013 5',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  shrink: 'M9 4v5H4M15 20v-5h5M9 9L4 4M15 15l5 5'
}
export type IconName = keyof typeof paths

export const Icon = ({name}: {name: IconName}) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={paths[name]} />
  </svg>
)

export const IconButton = ({
  icon,
  label,
  className = '',
  ...rest
}: {icon: IconName; label: string} & ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>
    <Icon name={icon} />
  </button>
)

export const Avatar = ({name, id, online}: {name: string; id: string; online?: boolean}) => {
  let hue = 0
  for (const char of id) hue = (hue * 31 + char.charCodeAt(0)) % 360
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map(word => [...word][0] ?? '')
    .join('')
    .toUpperCase()
  return (
    <span className="avatar" style={{'--hue': hue} as React.CSSProperties} aria-hidden="true">
      {initials || '?'}
      {online && <i className="dot" />}
    </span>
  )
}

export const Dialog = ({
  title,
  onClose,
  children,
  className = ''
}: {
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
}) => {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={title}
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
      onClick={event => event.target === ref.current && onClose()}
    >
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </header>
        {children}
      </div>
    </dialog>
  )
}

let toastText = ''
let toastTimer: ReturnType<typeof setTimeout>
export const toast = (text: string) => {
  toastText = text
  emit()
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastText = ''
    emit()
  }, 4000)
}
/** A popover, because only those can appear above an open dialog. */
export const Toast = () => {
  const ref = useRef<HTMLDivElement>(null)
  const text = toastText
  useEffect(() => {
    const el = ref.current
    if (!text || !el?.showPopover) return
    el.showPopover()
    return () => el.hidePopover()
  }, [text])
  return (
    <div ref={ref} popover="manual" className="toast" role="status">
      {text}
    </div>
  )
}

export const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = -1
  do {
    value /= 1024
    unit++
  } while (value >= 1024 && unit < units.length - 1)
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

export const formatTime = (ts: number) =>
  new Date(ts).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})

export const formatDay = (ts: number) => {
  const day = new Date(ts).toDateString()
  if (day === new Date().toDateString()) return 'Today'
  if (day === new Date(Date.now() - 864e5).toDateString()) return 'Yesterday'
  return new Date(ts).toLocaleDateString([], {day: 'numeric', month: 'short', year: 'numeric'})
}
