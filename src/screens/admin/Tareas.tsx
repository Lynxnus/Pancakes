import { useCallback, useEffect, useRef, useState } from 'react'
import {
  useAdmin, useAdminList, useAdminOverview, useDevices, useHousehold, usePacks, useProfiles, useRewards, useTasks, useToday, useZones,
} from '../../lib/data'
import { haptic, useGo } from '../../lib/native'
import { errMsg, supabase } from '../../lib/supabase'
import type { Pack, Task } from '../../lib/types'
import { pointsRange } from '../../lib/points'
import { Icon, TaskTile, UiTile } from '../../components/Icon'
import { Archived, ErrorText, MoveButtons } from '../../components/Kit'
import { AdminScreen, useShortcut, useSortable, useWide } from './common'
import { TaskForm, takeDeskReturn } from './Editor'

// ---------------------------------------------------------------------
// Panel (P16)
// ---------------------------------------------------------------------

export function AdminHome() {
  const { data: tasks } = useTasks()
  const { data: zones } = useZones()
  const { data: rewards } = useRewards()
  const { data: profiles } = useProfiles()
  const { data: house } = useHousehold()
  const { data: devices } = useDevices()
  const { data: packs } = usePacks()
  const { today } = useToday()
  const go = useGo()
  const featured = house?.featured_on === today ? tasks?.find((t) => t.id === house.featured_task_id) : undefined
  const n = (x: unknown[] | undefined, one: string, many: string) => x ? `${x.length} ${x.length === 1 ? one : many}` : ''

  const items = [
    { to: '/admin/tareas', icon: 'broom', title: 'Tareas', sub: n(tasks, 'tarea', 'tareas') },
    { to: '/admin/packs', icon: 'box', title: 'Packs de cantidades', sub: n(packs?.filter((p) => !p.archived), 'pack', 'packs') },
    { to: '/admin/zonas', icon: 'home', title: 'Zonas', sub: n(zones, 'zona', 'zonas') },
    { to: '/admin/premios', icon: 'gift', title: 'Premios', sub: n(rewards, 'premio', 'premios') },
    { to: '/admin/destacada', icon: 'star', title: 'Tarea destacada', sub: featured ? `Hoy: ${featured.name} x${Number(house!.featured_multiplier)}` : 'Ninguna hoy' },
    { to: '/admin/perfiles', icon: 'user', title: 'Perfiles', sub: n(profiles, 'perfil', 'perfiles') },
    { to: '/admin/registros', icon: 'feed', title: 'Registros', sub: 'Editar o eliminar' },
    { to: '/admin/casa', icon: 'home', title: 'Casa y aprobación', sub: house?.approval_required ? 'Aprobación activa' : 'Aprobación desactivada' },
    { to: '/admin/telefonos', icon: 'key', title: 'Teléfonos', sub: devices ? n(devices, 'vinculado', 'vinculados') : 'Vincular o desvincular' },
  ]
  return (
    <AdminScreen title="Administración" fallback="/perfil">
      <div className="admin-grid">
        {items.map((it, i) => (
          <button key={it.to} type="button" className="card tap stack gap-10 rise-in" style={{ padding: 14, ['--i' as string]: i }}
            onClick={() => { haptic(); go(it.to) }}>
            <UiTile icon={it.icon} seed={it.title} size={44} radius={14} />
            <span className="t-sm">{it.title}</span>
            <span className="t-cap" style={{ minHeight: 34 }}>{it.sub}</span>
          </button>
        ))}
      </div>
    </AdminScreen>
  )
}

const TIMEZONES = (() => {
  try { return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone').filter((z) => z.startsWith('America/') || z.startsWith('Europe/')) }
  catch { return ['America/Santiago'] }
})()

/** Casa y aprobación (v1.8): nombre, zona horaria y aprobación de registros. */
export function AdminCasa() {
  const { data: house } = useHousehold()
  const admin = useAdmin()
  const go = useGo()
  const [name, setName] = useState<string | null>(null)
  const [tz, setTz] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const n = name ?? house?.name ?? ''
  const z = tz ?? house?.timezone ?? 'America/Santiago'
  const dirty = !!house && (n.trim() !== house.name || z !== house.timezone)
  const save = async () => {
    if (!n.trim()) { setMsg('Escribe un nombre.'); return }
    setMsg(null)
    try {
      await admin.mutateAsync(() => supabase.from('household').update({ name: n.trim(), timezone: z }).eq('id', 1))
      setName(null); setTz(null); setMsg('Guardado.')
    } catch (e) { setMsg(errMsg(e)) }
  }
  return (
    <AdminScreen title="Casa y aprobación">
      <div className="stack gap-16" style={{ maxWidth: 720 }}>
        <ApprovalToggle />
        <div className="card stack gap-12" style={{ padding: 16 }}>
          <label className="stack gap-8">
            <span className="field-label">Nombre de la casa</span>
            <input className="input" value={n} maxLength={40} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </label>
          <label className="stack gap-8">
            <span className="field-label">Zona horaria</span>
            <select className="input" value={z} onChange={(e) => setTz(e.target.value)}>
              {(TIMEZONES.includes(z) ? TIMEZONES : [z, ...TIMEZONES]).map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <span className="t-cap">Define cuándo empieza cada día para rachas, la tarea destacada y los resúmenes.</span>
          </label>
          {msg && <p className="t-cap" role="status">{msg}</p>}
          <button type="button" className="btn" disabled={!dirty || admin.isPending} onClick={() => void save()}>{admin.isPending ? 'Guardando…' : 'Guardar'}</button>
        </div>
        <button type="button" className="btn ghost plain" onClick={() => go('/admin/destacada')}>Tarea destacada de hoy</button>
      </div>
    </AdminScreen>
  )
}

/** Aprobación de registros (v1.6): con ella activa, cada registro necesita el PIN de otra persona. */
function ApprovalToggle() {
  const { data: house } = useHousehold()
  const { data: profiles } = useProfiles()
  const admin = useAdmin()
  const on = !!house?.approval_required
  const withPin = profiles?.filter((p) => p.has_pin).length ?? 0
  return (
    <div className="card stack gap-10" style={{ marginTop: 16, padding: 16 }}>
      <div className="row gap-12">
        <div className="stack gap-6 grow">
          <span className="t-md">Aprobación de registros</span>
          <span className="t-cap">{on
            ? 'Activa: para registrar, otra persona escribe su PIN en el teléfono.'
            : 'Desactivada: cada persona registra sola.'}</span>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label="Aprobación de registros" disabled={!house || admin.isPending}
          onClick={() => { haptic(); admin.mutate(() => supabase.from('household').update({ approval_required: !on }).eq('id', 1)) }}
          style={{ width: 60, height: 36, borderRadius: 18, flexShrink: 0, position: 'relative', background: on ? 'var(--prim)' : 'var(--line)',
            boxShadow: `inset 0 0 0 2px ${on ? 'var(--prim-d)' : 'var(--line)'}`, transition: 'background-color 200ms' }}>
          <span style={{ position: 'absolute', top: 4, left: 4, width: 28, height: 28, borderRadius: '50%', background: '#fff',
            boxShadow: '0 2px 0 rgba(0,0,0,.15)', transform: on ? 'translateX(24px)' : 'none', transition: 'transform 200ms var(--ease-ios)' }} />
        </button>
      </div>
      {on && withPin < 2 && <span className="t-cap" style={{ color: 'var(--red)' }}>Solo {withPin === 1 ? 'un perfil tiene' : 'ningún perfil tiene'} PIN: para aprobar se necesita el PIN de otra persona.</span>}
    </div>
  )
}

// ---------------------------------------------------------------------
// Tareas (P17)
// ---------------------------------------------------------------------

const detalles = (t: Task) => (t.task_packs ?? []).length ? 'según cantidades'
  : t.task_fields.length === 0 ? 'sin preguntas' : t.task_fields.length === 1 ? '1 pregunta' : `${t.task_fields.length} preguntas`

/** "8 pts", "8–18" o "según cantidad". */
const puntos = (t: Task, packs: Pack[] | undefined) => {
  if ((t.task_packs ?? []).length) return 'según cantidad'
  const r = pointsRange(t, packs)
  return r.min === r.max ? `${r.min} pts` : `${r.min}–${r.max}`
}

const resumen = (t: Task) => t.task_fields.length === 0 ? ((t.task_packs ?? []).length ? 'Cantidades' : 'Sin preguntas') : t.task_fields.map((f) =>
  f.kind === 'zone' ? 'Zona' : f.kind === 'note' ? 'Nota'
    : f.kind === 'choice' ? `Opciones (${f.options?.length ?? 0})`
    : f.yes_points ? `Sí/No ${f.yes_points > 0 ? '+' : ''}${f.yes_points}` : 'Sí/No').join(' · ')

/** Puntos editables en la fila: se guardan al salir del campo o con Enter. */
function PointsCell({ task }: { task: Task }) {
  const admin = useAdmin()
  const [v, setV] = useState(String(task.points))
  useEffect(() => { setV(String(task.points)) }, [task.points])
  const commit = () => {
    const n = Math.min(1000, Math.max(1, parseInt(v, 10) || task.points))
    setV(String(n))
    if (n !== task.points) admin.mutate(() => supabase.from('tasks').update({ points: n }).eq('id', task.id))
  }
  return (
    <input className="cell-input num" inputMode="numeric" aria-label={`Puntos de ${task.name}`} value={v}
      onClick={(e) => e.stopPropagation()} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))}
      onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
  )
}

function AdminTasksDesk() {
  const { data } = useAdminList<Task>('tasks')
  const { data: packs } = usePacks()
  const { data: house } = useHousehold()
  const { data: ov } = useAdminOverview()
  const { today } = useToday()
  const admin = useAdmin()
  const [q, setQ] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [picked, setPicked] = useState<string | null>(takeDeskReturn)
  const search = useRef<HTMLInputElement>(null)
  const active = data?.filter((t) => !t.archived) ?? []
  const s = useSortable('tasks', active)
  const pool = showArchived ? data?.filter((t) => t.archived) ?? [] : s.list
  const shown = q.trim() ? pool.filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase())) : pool
  const current = picked && picked !== 'nueva' ? data?.find((t) => t.id === picked) : undefined
  useShortcut('n', useCallback(() => setPicked('nueva'), []))
  useShortcut('/', useCallback(() => search.current?.focus(), []))

  return (
    <AdminScreen title="Tareas" right={<>
      <input ref={search} className="input" style={{ width: 240, height: 44 }} placeholder="Buscar tarea…" aria-label="Buscar tarea"
        value={q} onChange={(e) => setQ(e.target.value)} />
      <select className="input" style={{ width: 'auto', height: 44 }} aria-label="Filtrar" value={showArchived ? 'arch' : 'act'}
        onChange={(e) => setShowArchived(e.target.value === 'arch')}>
        <option value="act">Activas ({active.length})</option>
        <option value="arch">Archivadas ({(data?.length ?? 0) - active.length})</option>
      </select>
      {!showArchived && active.length > 1 && s.toggle}
      <button type="button" className="btn" onClick={() => setPicked('nueva')}><Icon name="plus" size={20} stroke={3} /> Nueva tarea</button>
    </>}>
      <div className="desk-split">
        <div className="desk-list">
          <div className="dtable-wrap">
            <table className="dtable">
              <thead><tr><th>Tarea</th><th style={{ width: 100 }}>Puntos</th><th>Preguntas</th><th style={{ width: 90, textAlign: 'right' }}>30 días</th><th style={{ width: 120 }} /></tr></thead>
              <tbody>
                {shown.map((t, i) => {
                  const featured = house?.featured_task_id === t.id && house.featured_on === today
                  return (
                    <tr key={t.id} className={picked === t.id ? 'sel' : ''} style={{ cursor: 'pointer' }} onClick={() => setPicked(t.id)}>
                      <td>
                        <div className="row gap-10">
                          <TaskTile icon={t.icon} seed={t.id} size={34} radius={10} />
                          <button type="button" className="t-sm" style={{ textAlign: 'left' }} onClick={(e) => { e.stopPropagation(); setPicked(t.id) }}>{t.name}</button>
                          {featured && <span className="pill gold" style={{ fontSize: 12 }}>Destacada x{Number(house!.featured_multiplier)}</span>}
                        </div>
                      </td>
                      <td>{t.archived || pointsRange(t, packs).min !== pointsRange(t, packs).max || (t.task_packs ?? []).length
                        ? <span className="num t-cap" style={{ fontSize: 15, fontWeight: 800 }}>{puntos(t, packs)}</span> : <PointsCell task={t} />}</td>
                      <td className="t-cap" style={{ fontSize: 14 }}>{resumen(t)}</td>
                      <td className="num" style={{ textAlign: 'right', fontWeight: 800 }}>{ov ? ov.task_uses[t.id] ?? 0 : '–'}</td>
                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        {t.archived
                          ? <button type="button" className="btn ghost sm plain" disabled={admin.isPending}
                              onClick={() => admin.mutate(() => supabase.from('tasks').update({ archived: false }).eq('id', t.id))}>Restaurar</button>
                          : s.sorting && !q && <MoveButtons index={i} count={s.list.length} name={t.name} onMove={(to) => s.moveTo(i, to)} />}
                      </td>
                    </tr>
                  )
                })}
                {data && shown.length === 0 && <tr><td colSpan={5} className="t-cap">Nada coincide con la búsqueda.</td></tr>}
              </tbody>
            </table>
            <p className="t-cap" style={{ padding: '12px 16px', borderTop: '2px solid #F0F0F0' }}>Los puntos se guardan al salir del campo. Los registros anteriores conservan sus puntos.</p>
          </div>
          <ErrorText>{s.error ? errMsg(s.error) : admin.error ? errMsg(admin.error) : null}</ErrorText>
        </div>
        {picked === 'nueva'
          ? <TaskForm key="nueva" embedded onDone={(id) => setPicked(id ?? null)} />
          : current
            ? <TaskForm key={current.id + current.points} task={current} embedded onDone={(id) => { if (!id) setPicked(null) }} />
            : <section className="card desk-panel stack center gap-8" style={{ padding: 32, minHeight: 240, justifyContent: 'center' }}>
                <p className="t-md">Elige una tarea para editarla</p>
                <p className="t-cap">o presiona N para crear una nueva.</p>
              </section>}
      </div>
    </AdminScreen>
  )
}

export function AdminTasks() {
  return useWide() ? <AdminTasksDesk /> : <AdminTasksPhone />
}

function AdminTasksPhone() {
  const { data } = useAdminList<Task>('tasks')
  const { data: packs } = usePacks()
  const admin = useAdmin()
  const go = useGo()
  const active = data?.filter((t) => !t.archived) ?? []
  const archived = data?.filter((t) => t.archived) ?? []
  const s = useSortable('tasks', active)

  return (
    <AdminScreen title="Tareas" right={active.length > 1 ? s.toggle : undefined}
      cta={<button type="button" className="btn block lg" onClick={() => { haptic(); go('/admin/tareas/nueva') }}><Icon name="plus" size={22} stroke={3.2} /> Nueva tarea</button>}>
      {!data && <div className="card skeleton" style={{ height: 200, border: 0, boxShadow: 'none' }} />}
      <div className="stack gap-10">
        {s.list.map((t, i) => (
          <div key={t.id} className="card list-row">
            <TaskTile icon={t.icon} seed={t.id} size={44} radius={14} />
            <button type="button" className="grow stack" style={{ textAlign: 'left', minHeight: 44, justifyContent: 'center' }} disabled={s.sorting}
              onClick={() => { haptic(); go(`/admin/tareas/${t.id}`) }}>
              <span className="t-sm">{t.name}</span>
              <span className="t-cap">{detalles(t)}</span>
            </button>
            {s.sorting
              ? <MoveButtons index={i} count={s.list.length} name={t.name} onMove={(to) => s.moveTo(i, to)} />
              : <span className="pill num" style={{ fontSize: 15 }}>{puntos(t, packs)}</span>}
          </div>
        ))}
      </div>
      <ErrorText>{s.error ? errMsg(s.error) : null}</ErrorText>
      <Archived count={archived.length}>
        {archived.map((t) => (
          <div key={t.id} className="card list-row" style={{ opacity: .85 }}>
            <TaskTile icon={t.icon} seed={t.id} size={40} radius={12} />
            <span className="t-sm grow">{t.name}</span>
            <button type="button" className="btn ghost sm plain" disabled={admin.isPending}
              onClick={() => { haptic(); admin.mutate(() => supabase.from('tasks').update({ archived: false }).eq('id', t.id)) }}>Restaurar</button>
          </div>
        ))}
      </Archived>
    </AdminScreen>
  )
}

export { AdminTaskEditor } from './Editor'
