import { useCallback, useState } from 'react'
import { PinPad } from './PinPad'
import { supabase } from '../lib/supabase'

/**
 * Pide un PIN nuevo dos veces (y antes el actual, si `verifyProfile` tiene PIN).
 * Verificar el actual evita que otra persona del mismo teléfono lo cambie.
 */
export function PinFlow({ verifyProfile, onDone }: { verifyProfile?: string; onDone: (pin: string) => Promise<void> | void }) {
  const [step, setStep] = useState<'current' | 'new' | 'confirm'>(verifyProfile ? 'current' : 'new')
  const [first, setFirst] = useState('')
  const [k, setK] = useState(0)

  const check = useCallback(async (pin: string): Promise<'ok' | 'wrong_pin' | 'locked'> => {
    if (step === 'current') {
      const { data, error } = await supabase.rpc('enter_profile', { p_profile: verifyProfile, p_pin: pin })
      if (error) throw error
      return data as 'ok' | 'wrong_pin' | 'locked'
    }
    if (step === 'new') { setFirst(pin); return 'ok' }
    if (pin !== first) return 'wrong_pin'
    await onDone(pin)
    return 'ok'
  }, [step, first, verifyProfile, onDone])

  const next = useCallback(() => {
    if (step === 'current') setStep('new')
    else if (step === 'new') setStep('confirm')
    setK((n) => n + 1)
  }, [step])

  return (
    <div className="stack center gap-8">
      <p className="t-md">{step === 'current' ? 'Escribe tu PIN actual' : step === 'new' ? 'Elige un PIN nuevo' : 'Repite el PIN nuevo'}</p>
      <PinPad key={k} compact check={check} onOk={next}
        wrongText={step === 'confirm' ? 'No coincide. Vuelve a intentarlo.' : 'PIN incorrecto'} />
    </div>
  )
}
