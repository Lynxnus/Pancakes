import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import { haptic } from '../lib/native'
import { errMsg } from '../lib/supabase'

/** Teclado de PIN propio (el del sistema nunca aparece). Llama a `check` al completar 4 dígitos. */
export function PinPad({ check, onOk, compact = false, wrongText = 'PIN incorrecto' }: {
  check: (pin: string) => Promise<'ok' | 'wrong_pin' | 'locked'>
  onOk: () => void
  compact?: boolean
  wrongText?: string
}) {
  const [pin, setPin] = useState('')
  const [shake, setShake] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Las funciones se leen desde una ref: si cambian entre renders, la verificación
  // no se vuelve a ejecutar con el mismo PIN (antes podía guardarse dos veces).
  const fns = useRef({ check, onOk, wrongText })
  fns.current = { check, onOk, wrongText }

  useEffect(() => {
    if (pin.length !== 4) return
    const { check, onOk, wrongText } = fns.current
    setBusy(true)
    check(pin).then((r) => {
      haptic()
      if (r === 'ok') { onOk(); return }
      setShake((s) => s + 1); setPin('')
      setMsg(r === 'locked' ? 'Demasiados intentos. Espera un minuto.' : wrongText)
    }).catch((e) => { setPin(''); setMsg(errMsg(e)) }).finally(() => setBusy(false))
  }, [pin])

  const press = (k: string) => {
    if (busy) return
    haptic(); setMsg(null)
    if (k === 'del') setPin((p) => p.slice(0, -1))
    else if (pin.length < 4) setPin((p) => p + k)
  }
  const h = compact ? 56 : 64

  return (
    <div className="stack center gap-8">
      <div key={shake} className={shake ? 'row gap-16 shake' : 'row gap-16'} aria-live="polite" aria-label={`${pin.length} de 4 dígitos`}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} style={{ width: 20, height: 20, borderRadius: '50%',
            background: i < pin.length ? 'var(--prim)' : '#fff',
            border: `3px solid ${i < pin.length ? 'var(--prim-d)' : 'var(--line)'}`,
            transition: 'background-color 120ms, transform 200ms var(--ease-ios)',
            transform: i === pin.length - 1 ? 'scale(1.15)' : 'none' }} />
        ))}
      </div>
      <p className="t-body" role="alert" style={{ minHeight: 24, color: 'var(--red)' }}>{msg}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: compact ? '10px 12px' : '12px 14px', maxWidth: 340, width: '100%' }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k, i) => k === ''
          ? <div key={i} />
          : k === 'del'
            ? <button key={i} type="button" aria-label="Borrar" onClick={() => press('del')}
                style={{ height: h, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="back" size={30} />
              </button>
            : <button key={i} type="button" className="btn ghost" style={{ height: h, fontSize: 28 }} onClick={() => press(k)}>{k}</button>)}
      </div>
    </div>
  )
}
