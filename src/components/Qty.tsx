import { haptic } from '../lib/native'
import { Icon } from './Icon'

/** Contador −/n/+ con objetivos de 48 px. */
export function Counter({ value, max, onChange, label }: { value: number; max: number; onChange: (v: number) => void; label: string }) {
  const set = (v: number) => { const n = Math.min(max, Math.max(0, v)); if (n !== value) { haptic(); onChange(n) } }
  return (
    <div className="counter" role="group" aria-label={label}>
      <button type="button" aria-label={`Menos ${label}`} disabled={value <= 0} onClick={() => set(value - 1)}><Icon name="minus" size={20} stroke={3} /></button>
      <output className="num" aria-live="polite">{value}</output>
      <button type="button" aria-label={`Más ${label}`} disabled={value >= max} onClick={() => set(value + 1)}><Icon name="plus" size={20} stroke={3} /></button>
    </div>
  )
}

/** Fila de cantidad de un ítem: contador, o deslizador con −/+ para afinar. */
export function QtyRow({ name, label, value, max, control, onChange }: {
  name: string; label: string; value: number; max: number; control: 'stepper' | 'slider'; onChange: (v: number) => void
}) {
  if (control === 'slider') {
    return (
      <div className="qty-row stack" style={{ alignItems: 'stretch', gap: 6, paddingTop: 10, paddingBottom: 10 }}>
        <div className="row gap-12">
          <span className="t-md grow">{label}</span>
          <Counter value={value} max={max} onChange={onChange} label={name} />
        </div>
        <input type="range" className="slider" min={0} max={max} step={1} value={value} aria-label={label}
          onChange={(e) => onChange(Number(e.target.value))} onPointerUp={() => haptic()} />
      </div>
    )
  }
  return (
    <div className="qty-row">
      <span className="t-md grow">{label}</span>
      <Counter value={value} max={max} onChange={onChange} label={name} />
    </div>
  )
}
