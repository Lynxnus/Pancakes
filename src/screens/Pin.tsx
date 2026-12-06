import { useCallback } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { useProfiles } from '../lib/data'
import { useSession } from '../lib/session'
import { useGo } from '../lib/native'
import { Avatar } from '../components/Avatar'
import { TopBar } from '../components/TopBar'
import { PinPad } from '../components/PinPad'

export function Pin() {
  const { id } = useParams()
  const { data: profiles, refetch } = useProfiles(true)
  const { enterProfile } = useSession()
  const go = useGo()
  const profile = profiles?.find((p) => p.id === id)
  const check = useCallback(async (pin: string) => {
    try { return await enterProfile(id!, pin) }
    catch (e) {
      if (/Perfil no encontrado/.test(String((e as Error).message))) { await refetch(); go('/', { replace: true, kind: 'pop' }) }
      throw e
    }
  }, [enterProfile, id, refetch, go])
  const onOk = useCallback(() => go('/app', { replace: true, kind: 'profile' }), [go])

  if (profiles && !profile) return <Navigate to="/" replace />
  if (!profile) return null

  return (
    <main className="screen ui" style={{ paddingBottom: 'calc(var(--sab) + 24px)' }}>
      <TopBar fallback="/" />
      <div className="stack center gap-8" style={{ paddingTop: 6 }}>
        <Avatar name={profile.name} color={profile.color} size={96} />
        <h1 className="t-xl" style={{ marginTop: 6 }}>Hola, {profile.name}</h1>
        <p className="t-body mute" style={{ marginBottom: 12 }}>Escribe tu PIN</p>
        <PinPad check={check} onOk={onOk} />
      </div>
    </main>
  )
}
