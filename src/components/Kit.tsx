import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import { Sheet, useSheet } from './Sheet'
import { haptic } from '../lib/native'
import { errMsg } from '../lib/supabase'

/** Aviso breve sobre la barra inferior (sin alert()). */
export function useFlash(ms = 2600) {
  const [msg, setMsg] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = useCallback((m: string) => {
    setMsg(m); clearTimeout(timer.current)
    timer.current = setTimeout(() => setMsg(null), ms)
  }, [ms])
  useEffect(() => () => clearTimeout(timer.current), [])
  const node = msg ? <div className="toast" role="status" style={{ bottom: 'calc(var(--sab) + 18px)' }}><span>{msg}</span></div> : null
  return [node, show] as const
}

/** Hoja de confirmación ligada a `?sheet=name`. */
export function ConfirmSheet({ name, title, body, confirm, danger, onConfirm }: {
  name: string; title: string; body?: ReactNode; confirm: string; danger?: boolean
  onConfirm: () => Promise<unknown>
}) {
  const sheet = useSheet(name)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <Sheet open={sheet.open} onClose={() => { setErr(null); sheet.hide() }} label={title}>
      <div className="stack gap-16">
        <h2 className="t-lg">{title}</h2>
        {body && <div className="t-body mute">{body}</div>}
        {err && <p className="t-body" role="alert" style={{ color: 'var(--red)' }}>{err}</p>}
        <button type="button" className={`btn block ${danger ? 'danger' : ''}`} disabled={busy} onClick={async () => {
          haptic(); setBusy(true); setErr(null)
          try { await onConfirm(); sheet.hide() } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
        }}>{busy ? 'Un momento…' : confirm}</button>
        <button type="button" className="btn ghost block plain" onClick={sheet.hide}>Cancelar</button>
      </div>
    </Sheet>
  )
}

/** Número con botones − y + (objetivos de 44 px). */
export function Stepper({ value, onChange, min, max, step = 1, label }: {
  value: number; onChange: (v: number) => void; min: number; max: number; step?: number; label: string
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, v))
  return (
    <div className="row gap-12" role="group" aria-label={label}>
      <button type="button" className="iconbtn" aria-label="Menos" disabled={value <= min}
        onClick={() => { haptic(); onChange(clamp(value - step)) }}><Icon name="minus" size={20} /></button>
      <input className="input num" inputMode="numeric" pattern="[0-9]*" aria-label={label}
        style={{ width: 96, textAlign: 'center', fontSize: 24, fontWeight: 900, padding: '8px 10px' }}
        value={Number.isFinite(value) ? String(value) : ''}
        onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ''), 10); onChange(Number.isNaN(n) ? clamp(0) : Math.min(max, n)) }}
        onBlur={() => onChange(clamp(value))} />
      <button type="button" className="iconbtn" aria-label="Más" disabled={value >= max}
        onClick={() => { haptic(); onChange(clamp(value + step)) }}><Icon name="plus" size={20} /></button>
    </div>
  )
}

/** Botones para mover un elemento en una lista. */
export function MoveButtons({ index, count, onMove, name }: { index: number; count: number; onMove: (to: number) => void; name: string }) {
  return (
    <div className="row gap-6">
      <button type="button" className="iconbtn" style={{ width: 44, height: 44 }} aria-label={`Subir ${name}`} disabled={index === 0}
        onClick={() => { haptic(); onMove(index - 1) }}><span style={{ transform: 'rotate(90deg)', display: 'flex' }}><Icon name="back" size={18} /></span></button>
      <button type="button" className="iconbtn" style={{ width: 44, height: 44 }} aria-label={`Bajar ${name}`} disabled={index === count - 1}
        onClick={() => { haptic(); onMove(index + 1) }}><span style={{ transform: 'rotate(-90deg)', display: 'flex' }}><Icon name="back" size={18} /></span></button>
    </div>
  )
}

export function move<T>(list: T[], from: number, to: number): T[] {
  const out = [...list]
  const [x] = out.splice(from, 1)
  out.splice(to, 0, x)
  return out
}

/** Sección plegable para lo archivado. */
export function Archived({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  if (!count) return null
  return (
    <div className="stack gap-10" style={{ paddingTop: 20 }}>
      <button type="button" className="row gap-8 t-label" style={{ minHeight: 44 }} aria-expanded={open} onClick={() => { haptic(); setOpen(!open) }}>
        Archivados ({count})
        <span style={{ transform: open ? 'rotate(-90deg)' : 'rotate(90deg)', display: 'flex' }}><Icon name="next" size={16} /></span>
      </button>
      {open && children}
    </div>
  )
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null
  return <p className="t-body" role="alert" style={{ color: 'var(--red)' }}>{children}</p>
}
