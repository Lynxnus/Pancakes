import { useEffect, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { useProfiles } from '../lib/data'
import { useSession } from '../lib/session'
import { haptic, useGo } from '../lib/native'
import { errMsg } from '../lib/supabase'
import { Avatar } from '../components/Avatar'
import { Icon } from '../components/Icon'
import { TopBar } from '../components/TopBar'

/** PIN con teclado propio: el teclado del sistema nunca aparece. */
export function Pin() {
  const { id } = useParams()
  const { data: profiles } = useProfiles()
  const { enterProfile } = useSession()
  const go = useGo()
  const [pin, setPin] = useState('')
  const [shake, setShake] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const profile = profiles?.find((p) => p.id === id)

  useEffect(() => {
    if (pin.length !== 4 || !id) return
    setBusy(true)
    enterProfile(id, pin).then((r) => {
      if (r === 'ok') { haptic(); go('/app', { replace: true, kind: 'fade' }); return }
      haptic(); setShake((s) => s + 1); setPin('')
      setMsg(r === 'locked' ? 'Demasiados intentos. Espera un minuto.' : 'PIN incorrecto')
    }).catch((e) => { setPin(''); setMsg(errMsg(e)) }).finally(() => setBusy(false))
  }, [pin, id, enterProfile, go])

  if (profiles && !profile) return <Navigate to="/" replace />
  if (!profile) return null

  const press = (k: string) => {
    if (busy) return
    haptic(); setMsg(null)
    if (k === 'del') setPin((p) => p.slice(0, -1))
    else if (pin.length < 4) setPin((p) => p + k)
  }

  return (
    <main className="screen ui" style={{ paddingBottom: 'calc(var(--sab) + 24px)' }}>
      <TopBar fallback="/" />
      <div className="stack center gap-8" style={{ paddingTop: 6 }}>
        <Avatar name={profile.name} color={profile.color} size={96} />
        <h1 className="t-xl" style={{ marginTop: 6 }}>Hola, {profile.name}</h1>
        <p className="t-body mute">Escribe tu PIN</p>
        <div key={shake} className={shake ? 'row gap-16 shake' : 'row gap-16'} style={{ marginTop: 12 }} aria-live="polite"
          aria-label={`${pin.length} de 4 dígitos`}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} style={{ width: 20, height: 20, borderRadius: '50%',
              background: i < pin.length ? 'var(--prim)' : '#fff',
              border: `3px solid ${i < pin.length ? 'var(--prim-d)' : 'var(--line)'}`,
              transition: 'background-color 120ms, transform 200ms var(--spring)',
              transform: i === pin.length - 1 ? 'scale(1.15)' : 'none' }} />
          ))}
        </div>
        <p className="t-body" role="alert" style={{ minHeight: 24, color: 'var(--red)' }}>{msg}</p>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px 14px', padding: '12px 16px 0', maxWidth: 360, margin: '0 auto', width: '100%' }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k, i) => k === ''
          ? <div key={i} />
          : k === 'del'
            ? <button key={i} type="button" aria-label="Borrar" onClick={() => press('del')}
                style={{ height: 64, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="back" size={30} />
              </button>
            : <button key={i} type="button" className="btn ghost" style={{ height: 64, fontSize: 30 }} onClick={() => press(k)}>{k}</button>)}
      </div>
    </main>
  )
}
