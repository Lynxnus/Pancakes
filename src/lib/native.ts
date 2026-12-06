import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { flushSync } from 'react-dom'
import { syncScrollLock } from '../components/Sheet'

// ---------------------------------------------------------------------
// Entorno
// ---------------------------------------------------------------------

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

export const isIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// ---------------------------------------------------------------------
// Navegación con transiciones nativas (empujar / volver)
// ---------------------------------------------------------------------

export type NavKind = 'push' | 'pop' | 'fade' | 'profile' | 'none'

export function withTransition(kind: NavKind, update: () => void | Promise<void>) {
  const doc = document as Document & { startViewTransition?: (cb: () => void | Promise<void>) => { finished: Promise<void> } }
  if (kind === 'none' || !doc.startViewTransition || reducedMotion()) {
    void update()
    return
  }
  document.documentElement.dataset.nav = kind
  const t = doc.startViewTransition(update)
  t.finished.finally(() => { delete document.documentElement.dataset.nav })
}

/** Navegar con animación de empuje. `replace` evita apilar historial. */
export function useGo() {
  const navigate = useNavigate()
  return useCallback((to: string, opts: { kind?: NavKind; replace?: boolean; state?: unknown } = {}) => {
    withTransition(opts.kind ?? 'push', () => {
      const from = window.location.pathname
      flushSync(() => navigate(to, { replace: opts.replace, state: opts.state }))
      // Una pantalla nueva empieza arriba (las pestañas de /app recuerdan su propia posición).
      const now = window.location.pathname
      if (now !== from && !now.startsWith('/app')) window.scrollTo(0, 0)
    })
    setTimeout(syncScrollLock, 450)
  }, [navigate])
}

/** Volver con animación. Si no hay historial propio, va a `fallback`. */
export function useBack(fallback = '/app') {
  const navigate = useNavigate()
  const location = useLocation()
  return useCallback(() => {
    const canGoBack = location.key !== 'default' && window.history.length > 1
    if (!canGoBack) {
      withTransition('pop', () => { flushSync(() => navigate(fallback, { replace: true })) })
      return
    }
    withTransition('pop', () => new Promise<void>((resolve) => {
      const done = () => setTimeout(resolve, 20)
      window.addEventListener('popstate', done, { once: true })
      navigate(-1)
      setTimeout(resolve, 400)  // por si popstate no llega
    }))
  }, [navigate, location.key, fallback])
}

// ---------------------------------------------------------------------
// Scroll por pantalla (como pestañas nativas: cada una recuerda su posición)
// ---------------------------------------------------------------------

const scrollMemory = new Map<string, number>()

export function useScrollMemory() {
  const { pathname } = useLocation()
  useLayoutEffect(() => {
    window.scrollTo(0, scrollMemory.get(pathname) ?? 0)
    return () => { scrollMemory.set(pathname, window.scrollY) }
  }, [pathname])
}

export function scrollToTop() {
  window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' })
}

// ---------------------------------------------------------------------
// Teclado: publica su alto en --kb para que la acción principal quede encima
// ---------------------------------------------------------------------

export function useKeyboardInset() {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => {
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
      document.documentElement.style.setProperty('--kb', `${kb > 80 ? kb : 0}px`)
    }
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    update()
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
      document.documentElement.style.setProperty('--kb', '0px')
    }
  }, [])
}

// ---------------------------------------------------------------------
// Háptica
// iOS Safari no tiene Vibration API. Desde iOS 18, alternar un
// <input type="checkbox" switch> produce un toque háptico del sistema.
// Solo funciona dentro de un gesto del usuario; si no hay soporte, no pasa nada.
// ---------------------------------------------------------------------

let hapticLabel: HTMLLabelElement | null = null

export function haptic() {
  if ('vibrate' in navigator && !isIOS()) {
    try { navigator.vibrate(12) } catch { /* sin soporte */ }
    return
  }
  if (!isIOS()) return
  if (!hapticLabel) {
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.setAttribute('switch', '')
    input.id = 'pk-haptic'
    input.className = 'haptic-switch'
    input.tabIndex = -1
    input.setAttribute('aria-hidden', 'true')
    hapticLabel = document.createElement('label')
    hapticLabel.htmlFor = 'pk-haptic'
    hapticLabel.className = 'haptic-switch'
    hapticLabel.setAttribute('aria-hidden', 'true')
    document.body.append(input, hapticLabel)
  }
  hapticLabel.click()
}

// ---------------------------------------------------------------------
// Al volver a primer plano (iOS suspende la app en segundo plano)
// ---------------------------------------------------------------------

export function onResume(cb: () => void) {
  const vis = () => { if (document.visibilityState === 'visible') cb() }
  const show = (e: PageTransitionEvent) => { if (e.persisted) cb() }
  document.addEventListener('visibilitychange', vis)
  window.addEventListener('pageshow', show)
  window.addEventListener('online', cb)
  return () => {
    document.removeEventListener('visibilitychange', vis)
    window.removeEventListener('pageshow', show)
    window.removeEventListener('online', cb)
  }
}

// ---------------------------------------------------------------------
// Almacenamiento local simple
// ---------------------------------------------------------------------

export const store = {
  get<T>(k: string, d: T): T {
    try { const v = localStorage.getItem('pk.' + k); return v == null ? d : JSON.parse(v) as T } catch { return d }
  },
  set(k: string, v: unknown) {
    try { localStorage.setItem('pk.' + k, JSON.stringify(v)) } catch { /* modo privado */ }
  },
  del(k: string) { try { localStorage.removeItem('pk.' + k) } catch { /* */ } },
}

export async function requestPersistentStorage() {
  try { if (navigator.storage?.persist) await navigator.storage.persist() } catch { /* */ }
}

// ---------------------------------------------------------------------
// Animaciones de entrada solo la primera vez por sesión
// ---------------------------------------------------------------------

const visited = new Set<string>()
/** Devuelve '' la primera vez que se abre `key` y 'no-enter' las siguientes. */
export function useEnterClass(key: string) {
  const [cls] = useState(() => (visited.has(key) ? 'no-enter' : ''))
  useEffect(() => { visited.add(key) }, [key])
  return cls
}
