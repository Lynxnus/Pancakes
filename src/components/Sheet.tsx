import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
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
  }, [navigate, location, ])
  return { open, show, hide }
}

export function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const [closing, setClosing] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y0: number; t0: number; dy: number } | null>(null)

  const close = useCallback(() => {
    setClosing(true)
    setTimeout(() => { setClosing(false); onClose() }, 200)
  }, [onClose])

  // Bloquea el scroll del fondo mientras la hoja está abierta
  useEffect(() => {
    if (!open) return
    const y = window.scrollY
    const b = document.body.style
    const prev = { position: b.position, top: b.top, width: b.width }
    Object.assign(b, { position: 'fixed', top: `-${y}px`, width: '100%' })
    return () => { Object.assign(b, prev); window.scrollTo(0, y) }
  }, [open])

  if (!open) return null

  const onDown = (e: React.PointerEvent) => {
    const el = ref.current
    if (!el || el.scrollTop > 0) return
    drag.current = { y0: e.clientY, t0: performance.now(), dy: 0 }
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current; const el = ref.current
    if (!d || !el) return
    d.dy = Math.max(0, e.clientY - d.y0)
    if (d.dy > 4) {
      el.style.animation = 'none'
      el.style.transform = `translateY(${d.dy}px)`
    }
  }
  const onUp = () => {
    const d = drag.current; const el = ref.current
    drag.current = null
    if (!d || !el) return
    const v = d.dy / Math.max(1, performance.now() - d.t0)   // px/ms
    if (d.dy > 120 || v > 0.6) {
      el.style.setProperty('--drag', `${d.dy}px`)
      el.style.transform = ''
      close()
    } else {
      el.style.transition = 'transform 280ms var(--spring)'
      el.style.transform = 'translateY(0)'
      setTimeout(() => { if (el) el.style.transition = '' }, 300)
    }
  }

  return createPortal(
    <>
      <div className={`sheet-backdrop${closing ? ' closing' : ''}`} onClick={close} />
      <div ref={ref} className={`sheet ui${closing ? ' closing' : ''}`} role="dialog" aria-modal="true" aria-label={label}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <div className="grabber" />
        {children}
      </div>
    </>,
    document.body,
  )
}
