import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useSession } from '../lib/session'
import { haptic, useGo, useKeyboardInset } from '../lib/native'
import { errMsg, supabase } from '../lib/supabase'
import { Mascot } from '../components/Mascot'
import { InstallBanner } from '../components/Status'

/** Vincular este teléfono a la casa con el código del administrador. */
export function Join() {
  useKeyboardInset()
  const { status, refresh } = useSession()
  const go = useGo()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [shake, setShake] = useState(0)

  if (status !== 'locked') return <Navigate to="/" replace />

  const submit = async () => {
    if (code.length < 8 || busy) return
    setBusy(true); setErr(null)
    const { data, error } = await supabase.rpc('join_household', { p_code: code })
    setBusy(false)
    if (error) { setErr(errMsg(error)); return }
    if (!data) { haptic(); setShake((s) => s + 1); setErr('Ese código no es válido'); return }
    haptic()
    await refresh()
    go('/', { replace: true, kind: 'fade' })
  }

  return (
    <main className="screen with-cta stack gap-16">
      <InstallBanner />
      <div className="stack center gap-6" style={{ paddingTop: 24 }}>
        <Mascot layers={3} width={96} />
        <h1 className="t-xl">Entra a tu casa</h1>
        <p className="t-body mute" style={{ maxWidth: 300 }}>Pide el código a quien administra la casa. Solo se pide una vez en este teléfono.</p>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void submit() }} className="stack gap-12">
        <input key={shake} className={`input num${shake ? ' shake' : ''}`} value={code} aria-label="Código de la casa"
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
          placeholder="ABCD2345" autoCapitalize="characters" autoComplete="one-time-code" autoCorrect="off" spellCheck={false}
          enterKeyHint="go" style={{ textAlign: 'center', letterSpacing: 6, fontSize: 26, fontWeight: 900 }} />
        <p className="t-body" role="alert" style={{ minHeight: 24, color: 'var(--red)', textAlign: 'center' }}>{err}</p>
        <div className="cta-dock">
          <button type="submit" className="btn block lg" disabled={code.length < 8 || busy}>{busy ? 'Revisando…' : 'Entrar'}</button>
        </div>
      </form>
    </main>
  )
}
