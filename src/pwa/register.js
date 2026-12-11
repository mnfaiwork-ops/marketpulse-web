// Service worker registration plus the small amount of state the PWA banners
// need: whether a new worker is waiting, and the deferred install prompt.

const listeners = new Set()
const state = { updateReady: false, installEvent: null }

function emit() { for (const fn of listeners) fn({ ...state }) }

export function subscribePwa(fn) {
  listeners.add(fn)
  fn({ ...state })
  return () => listeners.delete(fn)
}

let waitingWorker = null

export function applyUpdate() {
  if (!waitingWorker) return window.location.reload()
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
  waitingWorker.postMessage('SKIP_WAITING')
}

export async function promptInstall() {
  const ev = state.installEvent
  if (!ev) return 'unavailable'
  ev.prompt()
  const choice = await ev.userChoice.catch(() => ({ outcome: 'dismissed' }))
  state.installEvent = null
  emit()
  return choice.outcome
}

export function registerServiceWorker() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault()
    state.installEvent = e
    emit()
  })
  window.addEventListener('appinstalled', () => { state.installEvent = null; emit() })

  // Only the built web app registers the worker: the Vite dev server
  // (import.meta.hot) would get stale modules from its cache, and the Electron
  // build loads from file://. import.meta.env.PROD is not used because a
  // NODE_ENV=development in .env turns it off for a real build too.
  if (import.meta.hot || !('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return

  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const track = worker => {
        if (!worker) return
        worker.addEventListener('statechange', () => {
          // "installed" with an existing controller means this is an update,
          // not the first install.
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            waitingWorker = worker
            state.updateReady = true
            emit()
          }
        })
      }
      if (reg.waiting && navigator.serviceWorker.controller) {
        waitingWorker = reg.waiting
        state.updateReady = true
        emit()
      }
      reg.addEventListener('updatefound', () => track(reg.installing))
      // Long-lived tabs (CS keeps it open all shift) check hourly.
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
    } catch (err) {
      console.warn('Service worker gagal didaftarkan:', err)
    }
  })
}

const LOGIN_KEY = 'mp.pwa.loginCount'
const SNOOZE_KEY = 'mp.pwa.installSnoozedUntil'

export function noteLogin() {
  try { localStorage.setItem(LOGIN_KEY, String(Number(localStorage.getItem(LOGIN_KEY) || 0) + 1)) } catch { /* ignore */ }
}

export function installSheetDue() {
  try {
    if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) return false
    if (Number(localStorage.getItem(LOGIN_KEY) || 0) < 2) return false
    return Date.now() > Number(localStorage.getItem(SNOOZE_KEY) || 0)
  } catch { return false }
}

export function snoozeInstall(days = 30) {
  try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + days * 864e5)) } catch { /* ignore */ }
}

export function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream
}
