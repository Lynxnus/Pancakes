import { Navigate } from 'react-router-dom'
import { isTrustedHere, useSession } from '../lib/session'
import { useProfiles } from '../lib/data'
import { haptic, useGo } from '../lib/native'
import { errMsg } from '../lib/supabase'
import { Avatar } from '../components/Avatar'
import { Icon } from '../components/Icon'
import { Mascot } from '../components/Mascot'
import { useState } from 'react'

export function Splash() {
  return (
    <div className="screen stack center" style={{ justifyContent: 'center' }} aria-busy="true">
      <Mascot layers={4} width={120} />
    </div>
  )
}

/** Decide la primera pantalla según el estado del dispositivo. */
export function Start() {
  const { status, error, refresh, profileId, remember } = useSession()
  if (status === 'loading') return <Splash />
  if (status === 'unconfigured') return <Message title="Falta configurar Supabase"
    body="Crea el archivo .env.local con VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (ver README)." />
  if (status === 'error') return <Message title="No pudimos abrir la casa" body={error ?? ''}
    action={<button type="button" className="btn" onClick={() => void refresh()}>Reintentar</button>} />
  if (status === 'empty') return <Navigate to="/bienvenida" replace />
  if (status === 'locked') return <Navigate to="/vincular" replace />
  if (profileId && remember) return <Navigate to="/app" replace />
  return <ProfilePicker />
}

function Message({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="screen stack center gap-16" style={{ justifyContent: 'center' }}>
      <Mascot layers={2} width={110} />
      <h1 className="t-lg">{title}</h1>
      <p className="t-body mute selectable" style={{ maxWidth: 320 }}>{body}</p>
      {action}
    </div>
  )
}

function ProfilePicker() {
  const { data: profiles, isLoading, refetch } = useProfiles(true)
  const { enterProfile } = useSession()
  const go = useGo()
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  if (isLoading) return <Splash />

  return (
    <main className="screen ui" style={{ paddingBottom: 'calc(var(--sab) + 24px)' }}>
      <div className="stack center gap-6" style={{ paddingTop: 24 }}>
        <Mascot layers={4} width={84} />
        <h1 className="t-xl">¿Quién eres?</h1>
        <p className="t-body mute">Toca tu perfil para entrar</p>
      </div>
      <div className="grid2" style={{ gap: 16, paddingTop: 28 }}>
        {profiles?.map((p, i) => (
          <button key={p.id} type="button" className="card tap stack center gap-10 rise-in"
            style={{ padding: '18px 10px 14px', ['--i' as string]: i, opacity: busy && busy !== p.id ? .5 : 1 }}
            disabled={!!busy}
            onClick={async () => {
              haptic()
              if (p.has_pin && !isTrustedHere(p.id)) { go(`/pin/${p.id}`); return }
              setBusy(p.id); setErr(null)
              try {
                const r = await enterProfile(p.id)
                if (r === 'ok') go('/app', { replace: true, kind: 'profile' })
                else if (r === 'need_pin') go(`/pin/${p.id}`)
              } catch (e) { setErr(errMsg(e)); void refetch() } finally { setBusy(null) }
            }}>
            <Avatar name={p.name} color={p.color} size={96} />
            <span className="t-lg">{p.name}</span>
            <span style={{ height: 22 }}>{p.role === 'admin' && <span className="pill gold">ADMIN</span>}</span>
          </button>
        ))}
        <button type="button" className="card tap stack center gap-10" style={{ padding: '18px 10px 14px', borderStyle: 'dashed' }}
          disabled={!!busy} onClick={() => { haptic(); go('/nuevo-perfil') }}>
          <span style={{ width: 96, height: 96, borderRadius: '50%', background: 'var(--bg-2, #F7F7F7)', border: '2px dashed var(--line)',
            display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="plus" size={40} stroke={3} color="var(--mute)" /></span>
          <span className="t-lg">Agregar</span>
          <span style={{ height: 22 }} />
        </button>
      </div>
      {err && <p className="t-body" role="alert" style={{ color: 'var(--red)', textAlign: 'center', marginTop: 16 }}>{err}</p>}
    </main>
  )
}
