import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAdmin, useAdminList, useMe, usePacks, useProfiles, useRewards, useZones } from '../../lib/data'
import { useSession } from '../../lib/session'
import { haptic, useGo } from '../../lib/native'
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

/** Escritorio (v1.8): ventana de al menos 1024 px y puntero fino. */
const WIDE = '(min-width: 1024px)'
export function useWide() {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(WIDE).matches)
  useEffect(() => {
    const m = window.matchMedia(WIDE)
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}

/** Atajo de teclado solo en escritorio; ignora lo que se escribe en campos (salvo con Ctrl/Cmd). */
export function useShortcut(key: string, fn: () => void, opts: { mod?: boolean; enabled?: boolean } = {}) {
  const { mod = false, enabled = true } = opts
  useEffect(() => {
    if (!enabled) return
    const h = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? '')
      if (mod ? !(e.ctrlKey || e.metaKey) : (e.ctrlKey || e.metaKey || e.altKey || typing)) return
      if (e.key.toLowerCase() !== key) return
      e.preventDefault(); fn()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [key, fn, mod, enabled])
}

function AdminNav() {
  const { pathname } = useLocation()
  const go = useGo()
  const { data: tasks } = useAdminList<{ id: string; archived: boolean }>('tasks')
  const { data: zones } = useZones()
  const { data: rewards } = useRewards()
  const { data: profiles } = useProfiles()
  const { data: packs } = usePacks()
  const items: [string, string, number | undefined][] = [
    ['/admin/tareas', 'Tareas', tasks?.filter((t) => !t.archived).length],
    ['/admin/packs', 'Packs', packs?.filter((p) => !p.archived).length],
    ['/admin/zonas', 'Zonas', zones?.length],
    ['/admin/premios', 'Premios y canjes', rewards?.length],
    ['/admin/perfiles', 'Perfiles', profiles?.length],
    ['/admin/registros', 'Registros', undefined],
    ['/admin/casa', 'Casa y aprobación', undefined],
    ['/admin/destacada', 'Tarea destacada', undefined],
    ['/admin/telefonos', 'Teléfonos', undefined],
  ]
  return (
    <nav className="admin-nav" aria-label="Administración">
      <button type="button" className="admin-nav-head" onClick={() => go('/admin', { replace: true, kind: 'none' })}>
        <span className="admin-logo">P</span>
        <span className="stack"><span className="t-sm">Pancakes</span><span className="t-cap">Administración</span></span>
      </button>
      {items.map(([to, label, n]) => {
        const on = pathname.startsWith(to)
        return (
          <button key={to} type="button" aria-current={on ? 'page' : undefined} className="admin-nav-item"
            onClick={() => go(to, { replace: true, kind: 'none' })}>
            <span>{label}</span>{n != null && <span className="num">{n}</span>}
          </button>
        )
      })}
      <button type="button" className="admin-nav-item" style={{ marginTop: 'auto' }} onClick={() => go('/app', { replace: true, kind: 'fade' })}>Volver a la app</button>
      <p className="t-cap" style={{ padding: '8px 12px' }}>Atajos: <b>N</b> nueva · <b>/</b> buscar · <b>Ctrl+S</b> guardar</p>
    </nav>
  )
}

/** Pantalla de administración. En escritorio: barra lateral + contenido ancho, sin barra inferior. */
export function AdminScreen({ title, right, children, cta, fallback = '/admin' }: {
  title: string; right?: ReactNode; children: ReactNode; cta?: ReactNode; fallback?: string
}) {
  const wide = useWide()
  if (wide) {
    return (
      <div className="admin-desk ui">
        <AdminNav />
        <main className="admin-desk-main">
          <header className="row gap-12" style={{ flexWrap: 'wrap', minHeight: 52 }}>
            <h1 className="t-lg grow" style={{ fontSize: 28 }}>{title}</h1>
            {right}
          </header>
          <div style={{ paddingTop: 12 }}>{children}</div>
          {cta && <div style={{ maxWidth: 420, marginTop: 20 }}>{cta}</div>}
        </main>
      </div>
    )
  }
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
