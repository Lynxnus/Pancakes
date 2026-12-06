import { useState, type ReactNode } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { useAdmin, useMe } from '../../lib/data'
import { useSession } from '../../lib/session'
import { haptic } from '../../lib/native'
import { supabase } from '../../lib/supabase'
import { TopBar } from '../../components/TopBar'
import { PinPad } from '../../components/PinPad'
import { move } from '../../components/Kit'
import { Splash } from '../Start'

// El panel pide el PIN una vez por sesión de la app: si el teléfono quedó abierto en el
// perfil de quien administra, otra persona no entra al panel con solo tocarlo.
// (El servidor igual valida cada cambio con is_admin().)
const unlocked = new Set<string>()

export function RequireAdmin() {
  const me = useMe()
  const { profileId } = useSession()
  const [ok, setOk] = useState(() => !!profileId && unlocked.has(profileId))
  if (!me) return <Splash />
  if (me.role !== 'admin') return <Navigate to="/app" replace />
  if (!ok) {
    return (
      <main className="screen ui stack gap-16">
        <TopBar title="Administración" />
        <div className="stack center gap-8" style={{ paddingTop: 24 }}>
          <p className="t-md">Escribe tu PIN para entrar</p>
          <PinPad check={async (pin) => {
            const { data, error } = await supabase.rpc('enter_profile', { p_profile: me.id, p_pin: pin })
            if (error) throw error
            return data as 'ok' | 'wrong_pin' | 'locked'
          }} onOk={() => { unlocked.add(me.id); setOk(true) }} />
        </div>
      </main>
    )
  }
  return <Outlet />
}

/** Pantalla de administración: más ancha en escritorio (P24). */
export function AdminScreen({ title, right, children, cta, fallback = '/admin' }: {
  title: string; right?: ReactNode; children: ReactNode; cta?: ReactNode; fallback?: string
}) {
  return (
    <main className={`screen wide ui ${cta ? 'with-cta' : ''}`} style={cta ? undefined : { paddingBottom: 'calc(var(--sab) + 32px)' }}>
      <TopBar title={title} right={right} fallback={fallback} />
      <div style={{ paddingTop: 12 }}>{children}</div>
      {cta && <div className="cta-dock">{cta}</div>}
    </main>
  )
}

/** Orden manual de un catálogo: los cambios se guardan al instante. */
export function useSortable<T extends { id: string }>(table: 'tasks' | 'zones' | 'rewards' | 'profiles', items: T[]) {
  const admin = useAdmin()
  const [sorting, setSorting] = useState(false)
  const [local, setLocal] = useState<T[] | null>(null)
  const list = sorting && local ? local : items
  const moveTo = (from: number, to: number) => {
    const next = move(list, from, to)
    setLocal(next)
    admin.mutate(() => supabase.rpc('set_sort_order', { p_table: table, p_ids: next.map((x) => x.id) }))
  }
  const toggle = (
    <button type="button" className="btn ghost sm plain" aria-pressed={sorting}
      onClick={() => { haptic(); setLocal(sorting ? null : items); setSorting(!sorting) }}>
      {sorting ? 'Listo' : 'Ordenar'}
    </button>
  )
  return { list, sorting, toggle, moveTo, error: admin.error }
}
