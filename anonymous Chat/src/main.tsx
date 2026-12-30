import {createRoot} from 'react-dom/client'
import {attachCalls, detachCalls} from './call'
import {APP_NAME} from './config'
import {setHooks, start} from './net'
import {App} from './ui/App'
import {notify} from './ui/notify'
import './ui/style.css'

setHooks({onSession: attachCalls, onSessionEnd: detachCalls, onIncoming: notify})

const root = createRoot(document.getElementById('root')!)

// iOS Safari slides the whole page up when the keyboard opens, hiding the chat header.
// Fitting the app to the part above the keyboard keeps everything in view.
const fitAbove = (keyboardHeight: number) => {
  document.documentElement.toggleAttribute('data-keyboard', keyboardHeight > 0)
  document.getElementById('root')!.style.height = keyboardHeight
    ? `calc(100% - ${keyboardHeight}px)`
    : ''
  if (keyboardHeight) scrollTo(0, 0)
}
if (window.visualViewport) {
  const view = window.visualViewport
  const fit = () => {
    if (view.scale > 1.01) return // zoomed in by the user
    const covered = innerHeight - view.height
    fitAbove(covered > 100 ? covered : 0)
  }
  view.addEventListener('resize', fit)
  view.addEventListener('scroll', fit)
}

const run = () => {
  root.render(<App />)
  start().catch(err => {
    console.error(err)
    root.render(
      <p className="fatal">
        This browser blocked local storage, which the app needs to keep your chats.
        Turn off private browsing or allow site data, then reload.
      </p>
    )
  })
}

// Two open tabs would fight over the same identity and the same calls.
if (navigator.locks) {
  void navigator.locks.request('anonymous-chat', {ifAvailable: true}, lock => {
    if (lock) {
      run()
      return new Promise(() => {})
    }
    root.render(
      <p className="fatal">
        {APP_NAME} is already open in another tab. Use that one, or close it and reload
        this page.
      </p>
    )
  })
} else run()

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('./sw.js').catch(() => {})
}
