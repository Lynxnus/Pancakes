import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useSession } from '../lib/session'
import { PALETTE } from '../lib/colors'
import { haptic, useGo, useKeyboardInset } from '../lib/native'
import { errMsg, supabase } from '../lib/supabase'
import { Mascot } from '../components/Mascot'
import { Icon } from '../components/Icon'
import { InstallBanner } from '../components/Status'

/** Primer uso: crea la casa y el perfil administrador. */
export function Setup() {
  useKeyboardInset()
  const { status, refresh } = useSession()
  const go = useGo()
  const [house, setHouse] = useState('')
  const [name, setName] = useState('')
  const [color, setColor] = useState(PALETTE[0][0])
  const [pin, setPin] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  if (status !== 'empty' && !code) return <Navigate to="/" replace />

  if (code) {
    return (
      <main className="screen with-cta stack gap-16">
        <div className="stack center gap-8" style={{ paddingTop: 32 }}>
          <Mascot layers={4} width={110} bounce />
          <h1 className="t-xl">¡Casa creada!</h1>
          <p className="t-body mute" style={{ maxWidth: 320 }}>Con este código se vinculan los teléfonos de la casa. Guárdalo; también puedes crear uno nuevo desde Ajustes.</p>
        </div>
        <div className="card stack center gap-10" style={{ padding: 18 }}>
          <div className="t-xl num selectable" style={{ letterSpacing: 6, fontSize: 36 }}>{code}</div>
          <div className="row gap-10">
            <button type="button" className="btn ghost sm plain" onClick={() => { void navigator.clipboard?.writeText(code); haptic() }}>
              <Icon name="copy" size={18} /> Copiar
            </button>
            {'share' in navigator && (
              <button type="button" className="btn ghost sm plain" onClick={() => void navigator.share({ text: `Código para entrar a Pancakes: ${code}` }).catch(() => {})}>
                <Icon name="share" size={18} /> Compartir
              </button>
            )}
          </div>
        </div>
        <div className="cta-dock">
          <button type="button" className="btn block lg" onClick={async () => { await refresh(); go('/app', { replace: true, kind: 'fade' }) }}>Entrar</button>
        </div>
      </main>
    )
  }

  const valid = name.trim().length > 0 && /^\d{4}$/.test(pin)
  const submit = async () => {
    if (!valid || busy) return
    setBusy(true); setErr(null)
    const { data, error } = await supabase.rpc('setup_household', {
      p_house_name: house, p_admin_name: name.trim(), p_admin_color: color, p_admin_pin: pin,
    })
    setBusy(false)
    if (error) { setErr(errMsg(error)); return }
    haptic()
    setCode(data as string)
  }

  return (
    <main className="screen with-cta stack gap-16">
      <InstallBanner />
      <div className="stack center gap-6" style={{ paddingTop: 12 }}>
        <Mascot layers={3} width={84} />
        <h1 className="t-xl">Bienvenido a Pancakes</h1>
        <p className="t-body mute">Crea tu casa. Tú serás quien la administra.</p>
      </div>
      <form className="stack gap-16" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <label className="stack gap-8">
          <span className="t-sm">Nombre de la casa</span>
          <input className="input" value={house} onChange={(e) => setHouse(e.target.value)} placeholder="Nuestra casa"
            autoComplete="off" enterKeyHint="next" maxLength={40} />
        </label>
        <label className="stack gap-8">
          <span className="t-sm">Tu nombre</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Mamá, Papá, Cata…"
            autoComplete="given-name" autoCapitalize="words" enterKeyHint="next" maxLength={24} />
        </label>
        <fieldset className="stack gap-8" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="t-sm" style={{ marginBottom: 8 }}>Tu color</legend>
          <div className="row gap-10" style={{ flexWrap: 'wrap' }}>
            {PALETTE.map(([c, d]) => (
              <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={color === c} onClick={() => { haptic(); setColor(c) }}
                style={{ width: 44, height: 44, borderRadius: '50%', background: c, boxShadow: `0 3px 0 ${d}`,
                  outline: color === c ? '3px solid var(--ink)' : 'none', outlineOffset: 3 }} />
            ))}
          </div>
        </fieldset>
        <label className="stack gap-8">
          <span className="t-sm">PIN de administrador (4 dígitos)</span>
          <input className="input num" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            inputMode="numeric" pattern="[0-9]*" autoComplete="new-password" enterKeyHint="done" placeholder="••••"
            style={{ letterSpacing: 8, fontSize: 22 }} />
          <span className="t-cap">Protege el panel de administración.</span>
        </label>
        {err && <p className="t-body" role="alert" style={{ color: 'var(--red)' }}>{err}</p>}
        <div className="cta-dock">
          <button type="submit" className="btn block lg" disabled={!valid || busy}>{busy ? 'Creando…' : 'Crear casa'}</button>
        </div>
      </form>
    </main>
  )
}
