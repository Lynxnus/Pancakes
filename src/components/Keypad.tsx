import { useEffect, useState, type ReactNode } from 'react'
import { haptic } from '../lib/native'
import { Icon } from './Icon'
import { Sheet } from './Sheet'

export interface PadConfig {
  title: string
  sub?: string
  value: number
  min: number
  max: number
  /** Si está, aparece "Igual a base". */
  base?: number
  unit?: string
  hint?: (v: number) => ReactNode
  onDone: (v: number) => void
}

/**
 * Teclado de puntos (v1.9): el número grande arriba, atajos −5 / +5 / ×2 / igual a base y dígitos.
 * La primera tecla reemplaza el valor (como al seleccionar todo en iOS).
 */
export function Keypad({ open, config, onClose }: { open: boolean; config: PadConfig | null; onClose: () => void }) {
  const [v, setV] = useState(0)
  const [fresh, setFresh] = useState(true)
  useEffect(() => { if (open && config) { setV(config.value); setFresh(true) } }, [open, config])
  if (!config) return <Sheet open={false} onClose={onClose} label="Teclado">{null}</Sheet>
  const clamp = (n: number) => Math.min(config.max, Math.max(config.min, n))
  const set = (n: number) => { haptic(); setV(clamp(n)); setFresh(false) }
  const digit = (d: number) => {
    haptic()
    const next = fresh ? d : v * 10 + d
    setV(Math.min(config.max, next)); setFresh(false)
  }
  const del = () => { haptic(); setV(Math.trunc(v / 10)); setFresh(false) }
  const done = () => { haptic(); config.onDone(clamp(v)); onClose() }
  const out = v < config.min || v > config.max

  return (
    <Sheet open={open} onClose={onClose} label={config.title}>
      <div className="stack gap-12">
        <div className="row gap-8">
          <div className="stack grow" style={{ gap: 2 }}>
            <h2 className="t-md">{config.title}</h2>
            {config.sub && <span className="t-cap">{config.sub}</span>}
          </div>
          <button type="button" className="btn ghost sm plain" onClick={onClose}>Cancelar</button>
        </div>
        <div className="row center gap-8" style={{ justifyContent: 'center', padding: '6px 0' }}>
          <output className="num" aria-live="polite" style={{ fontSize: 56, fontWeight: 900, lineHeight: 1 }}>{v < 0 ? `−${-v}` : v}</output>
          <span className="t-md mute">{config.unit ?? 'pts'}</span>
        </div>
        {config.hint && <p className="t-cap" style={{ textAlign: 'center', minHeight: 20 }}>{config.hint(clamp(v))}</p>}
        <div className="row gap-8">
          <button type="button" className="chip grow" style={{ justifyContent: 'center' }} onClick={() => set(v - 5)}>−5</button>
          <button type="button" className="chip grow" style={{ justifyContent: 'center' }} onClick={() => set(v + 5)}>+5</button>
          <button type="button" className="chip grow" style={{ justifyContent: 'center' }} onClick={() => set(v * 2)}>×2</button>
          {config.base != null && <button type="button" className="chip grow" style={{ justifyContent: 'center', whiteSpace: 'nowrap' }} aria-label="Igual a la base" onClick={() => set(config.base!)}>= base</button>}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
            <button key={d} type="button" className="key num" onClick={() => digit(d)}>{d}</button>
          ))}
          {config.min < 0
            ? <button type="button" className="key num" aria-label="Cambiar signo" onClick={() => set(-v)}>±</button>
            : <span />}
          <button type="button" className="key num" onClick={() => digit(0)}>0</button>
          <button type="button" className="key" aria-label="Borrar" onClick={del}><Icon name="back" size={22} /></button>
        </div>
        <button type="button" className="btn block lg" disabled={out} onClick={done}>Listo</button>
      </div>
    </Sheet>
  )
}
