import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'

/**
 * Hoja inferior ligada al historial: abrirla agrega una entrada, así el gesto
 * o botón "volver" la cierra primero (como en iOS) en vez de salir de la pantalla.
 */
export function useSheet(name: string) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const open = params.get('sheet') === name
  const show = useCallback(() => {
    const p = new URLSearchParams(location.search); p.set('sheet', name)
    navigate({ pathname: location.pathname, search: p.toString() }, { state: { sheet: true } })
  }, [navigate, location.pathname, location.search, name])
  const hide = useCallback(() => {
    if ((location.state as { sheet?: boolean } | null)?.sheet) navigate(-1)
    else {
      const p = new URLSearchParams(location.search); p.delete('sheet')
      navigate({ pathname: location.pathname, search: p.toString() }, { replace: true })
    }
  }, [navigate, location])
  /** Reemplaza esta hoja por otra sin apilar historial. */
  const swap = useCallback((other: string) => {
    const p = new URLSearchParams(location.search); p.set('sheet', other)
    navigate({ pathname: location.pathname, search: p.toString() }, { replace: true, state: location.state })
  }, [navigate, location])
  return { open, show, hide, swap }
}

// Bloqueo del scroll del documento con contador: si una hoja se abre mientras otra
// todavía anima su salida, guardar y restaurar el valor anterior dejaba la página
// bloqueada para siempre (no se podía deslizar, p. ej. en "Nuevo perfil").
let locks = 0
/** El fondo solo se bloquea si de verdad hay una hoja en pantalla: así nunca queda pegado. */
export function syncScrollLock() {
  const on = locks > 0 && !!document.querySelector('.sheet')
  document.documentElement.style.overflow = on ? 'hidden' : ''
}
function lockScroll(d: 1 | -1) {
  locks = Math.max(0, locks + d)
  syncScrollLock()
  if (d < 0) setTimeout(syncScrollLock, 0)
}
if (typeof window !== 'undefined') {
  for (const ev of ['popstate', 'pageshow', 'focus']) window.addEventListener(ev, () => setTimeout(syncScrollLock, 50))
}

// Curva de las hojas de iOS: arranca rápido y se asienta sin rebote.
const EASE = 'cubic-bezier(.32,.72,0,1)'
const IN_MS = 460
const OUT_MS = 260

/**
 * La animación se hace con transiciones de `transform` en la capa del compositor:
 * - el elemento se monta ya fuera de pantalla y se mueve en el cuadro siguiente,
 *   para que la animación no compita con el render de React;
 * - el fondo NO se bloquea cambiando el body (eso fuerza a recalcular toda la página
 *   y era lo que hacía subir la hoja "a saltos"): el telón absorbe los toques.
 */
export function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const [mounted, setMounted] = useState(open)
  const sheet = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y0: number; t0: number; dy: number; active: boolean } | null>(null)
  const closingByUser = useRef(false)

  useEffect(() => { if (open) setMounted(true) }, [open])

  const animate = useCallback((to: 'in' | 'out', from?: number) => {
    const s = sheet.current, b = backdrop.current
    if (!s || !b) return
    const ms = to === 'in' ? IN_MS : OUT_MS
    s.style.transition = 'none'
    if (from != null) s.style.transform = `translate3d(0, ${from}px, 0)`
    void s.offsetHeight   // fija el punto de partida
    s.style.transition = `transform ${ms}ms ${EASE}`
    b.style.transition = `opacity ${ms}ms ${EASE}`
    s.style.transform = to === 'in' ? 'translate3d(0, 0, 0)' : 'translate3d(0, 100%, 0)'
    b.style.opacity = to === 'in' ? '1' : '0'
  }, [])

  // Entrada: primer cuadro fuera de pantalla, segundo cuadro animando.
  useLayoutEffect(() => {
    if (!mounted || !open) return
    const r = requestAnimationFrame(() => requestAnimationFrame(() => animate('in')))
    return () => cancelAnimationFrame(r)
  }, [mounted, open, animate])

  // Salida: también cuando se cierra con el gesto de volver de Safari.
  useEffect(() => {
    if (open || !mounted) return
    animate('out')
    const t = setTimeout(() => { setMounted(false); closingByUser.current = false }, OUT_MS)
    return () => clearTimeout(t)
  }, [open, mounted, animate])

  // Mientras está abierta, el documento no hace scroll (sin tocar el layout del body).
  useEffect(() => {
    if (!mounted) return
    lockScroll(1)
    return () => lockScroll(-1)
  }, [mounted])

  const requestClose = useCallback(() => {
    if (closingByUser.current) return
    closingByUser.current = true
    onClose()   // cambia la URL; el efecto de salida anima
  }, [onClose])

  if (!mounted) return null

  const onDown = (e: React.PointerEvent) => {
    const s = sheet.current
    if (!s || s.scrollTop > 0) return
    drag.current = { y0: e.clientY, t0: performance.now(), dy: 0, active: false }
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current, s = sheet.current, b = backdrop.current
    if (!d || !s || !b) return
    const dy = e.clientY - d.y0
    if (!d.active && dy > 6) { d.active = true; s.style.transition = 'none'; b.style.transition = 'none' }
    if (!d.active) return
    // Resistencia al tirar hacia arriba, como en iOS
    d.dy = dy > 0 ? dy : dy / 4
    s.style.transform = `translate3d(0, ${d.dy}px, 0)`
    b.style.opacity = String(Math.max(0, 1 - Math.max(0, d.dy) / (s.offsetHeight || 1)))
  }
  const onUp = () => {
    const d = drag.current
    drag.current = null
    if (!d?.active) return
    const v = d.dy / Math.max(1, performance.now() - d.t0)   // px/ms
    if (d.dy > 110 || v > 0.55) requestClose()
    else animate('in')
  }

  return createPortal(
    <>
      <div ref={backdrop} className="sheet-backdrop" onClick={requestClose}
        onTouchMove={(e) => e.preventDefault()} style={{ opacity: 0 }} />
      <div ref={sheet} className="sheet ui" role="dialog" aria-modal="true" aria-label={label}
        style={{ transform: 'translate3d(0, 100%, 0)' }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <div className="grabber" />
        {children}
      </div>
    </>,
    document.body,
  )
}
