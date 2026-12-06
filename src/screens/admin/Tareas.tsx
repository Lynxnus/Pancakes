import { useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import {
  useAdmin, useAdminList, useDevices, useHousehold, useProfiles, useRewards, useTasks, useToday, useZones,
} from '../../lib/data'
import { haptic, useBack, useGo, useKeyboardInset } from '../../lib/native'
import { errMsg, supabase } from '../../lib/supabase'
import type { FieldKind, Task } from '../../lib/types'
import { Icon, TASK_ICONS, TaskTile } from '../../components/Icon'
import { Archived, ConfirmSheet, ErrorText, MoveButtons, Stepper, move } from '../../components/Kit'
import { useSheet } from '../../components/Sheet'
import { AdminScreen, useSortable } from './common'
import { Splash } from '../Start'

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
  const { today } = useToday()
  const go = useGo()
  const featured = house?.featured_on === today ? tasks?.find((t) => t.id === house.featured_task_id) : undefined
  const n = (x: unknown[] | undefined, one: string, many: string) => x ? `${x.length} ${x.length === 1 ? one : many}` : ''

  const items = [
    { to: '/admin/tareas', icon: 'broom', title: 'Tareas', sub: n(tasks, 'tarea', 'tareas') },
    { to: '/admin/zonas', icon: 'home', title: 'Zonas', sub: n(zones, 'zona', 'zonas') },
    { to: '/admin/premios', icon: 'gift', title: 'Premios', sub: n(rewards, 'premio', 'premios') },
    { to: '/admin/destacada', icon: 'star', title: 'Tarea destacada', sub: featured ? `Hoy: ${featured.name} x${Number(house!.featured_multiplier)}` : 'Ninguna hoy' },
    { to: '/admin/perfiles', icon: 'user', title: 'Perfiles', sub: n(profiles, 'perfil', 'perfiles') },
    { to: '/admin/registros', icon: 'feed', title: 'Registros', sub: 'Editar o eliminar' },
    { to: '/admin/telefonos', icon: 'key', title: 'Teléfonos', sub: devices ? n(devices, 'vinculado', 'vinculados') : 'Vincular o desvincular' },
  ]
  return (
    <AdminScreen title="Administración" fallback="/perfil">
      <div className="admin-grid">
        {items.map((it, i) => (
          <button key={it.to} type="button" className="card tap stack gap-10 rise-in" style={{ padding: 14, ['--i' as string]: i }}
            onClick={() => { haptic(); go(it.to) }}>
            <TaskTile icon={it.icon} seed={it.title} size={44} radius={14} />
            <span className="t-sm">{it.title}</span>
            <span className="t-cap" style={{ minHeight: 34 }}>{it.sub}</span>
          </button>
        ))}
      </div>
      <ApprovalToggle />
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

const detalles = (t: Task) => t.task_fields.length === 0 ? 'sin detalles' : t.task_fields.length === 1 ? '1 detalle' : `${t.task_fields.length} detalles`

export function AdminTasks() {
  const { data } = useAdminList<Task>('tasks')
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
              : <span className="pill num" style={{ fontSize: 15 }}>{t.points} pts</span>}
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

// ---------------------------------------------------------------------
// Editor de tarea (P18)
// ---------------------------------------------------------------------

const KIND_LABEL: Record<FieldKind, string> = { zone: 'Zona de la casa', yesno: 'Sí / No', note: 'Nota (texto opcional)', choice: 'Opciones' }
const KIND_DEFAULT: Record<FieldKind, string> = { zone: '¿En qué parte de la casa?', yesno: '', note: 'Nota', choice: '' }

interface DraftOption { id: string; label: string; points: number }
interface DraftField { key: string; id: string | null; kind: FieldKind; label: string; yes_points: number; options: DraftOption[] }
const newOption = (label = ''): DraftOption => ({ id: crypto.randomUUID().replace(/-/g, '').slice(0, 12), label, points: 0 })

export function AdminTaskEditor() {
  const { id } = useParams()
  const { data } = useAdminList<Task>('tasks')
  if (id === 'nueva') return <TaskForm key="nueva" />
  if (!data) return <Splash />
  const task = data.find((t) => t.id === id)
  if (!task) return <Navigate to="/admin/tareas" replace />
  return <TaskForm key={task.id} task={task} />
}

function TaskForm({ task }: { task?: Task }) {
  useKeyboardInset()
  const admin = useAdmin()
  const back = useBack('/admin/tareas')
  const [name, setName] = useState(task?.name ?? '')
  const [icon, setIcon] = useState(task?.icon ?? 'broom')
  const [points, setPoints] = useState(task?.points ?? 5)
  const [fields, setFields] = useState<DraftField[]>(() =>
    (task?.task_fields ?? []).map((f) => ({ key: f.id, id: f.id, kind: f.kind, label: f.label,
      yes_points: f.yes_points ?? 0, options: (f.options ?? []).map((o) => ({ ...o })) })))
  const [err, setErr] = useState<string | null>(null)
  const archive = useSheet('archivar')

  const has = (k: FieldKind) => fields.some((f) => f.kind === k)
  const add = (kind: FieldKind) => {
    haptic()
    setFields([...fields, { key: crypto.randomUUID(), id: null, kind, label: KIND_DEFAULT[kind], yes_points: 0,
      options: kind === 'choice' ? [newOption(), newOption()] : [] }])
  }
  const patch = (key: string, ch: Partial<DraftField>) => setFields(fields.map((x) => x.key === key ? { ...x, ...ch } : x))
  const invalid = !name.trim() ? 'Escribe el nombre de la tarea.'
    : fields.some((f) => !f.label.trim()) ? 'Escribe la pregunta de cada detalle.'
    : fields.some((f) => f.kind === 'choice' && (f.options.length < 2 || f.options.some((o) => !o.label.trim())))
      ? 'Cada pregunta con opciones necesita al menos 2 opciones con texto.' : null

  const save = async () => {
    if (invalid) { setErr(invalid); return }
    setErr(null); haptic()
    try {
      await admin.mutateAsync(() => supabase.rpc('save_task', {
        p_task: task?.id ?? null, p_name: name.trim(), p_icon: icon, p_points: points,
        p_fields: fields.map((f) => ({ id: f.id, kind: f.kind, label: f.label.trim(), yes_points: f.yes_points,
          options: f.options.map((o) => ({ id: o.id, label: o.label.trim(), points: o.points })) })),
      }))
      back()
    } catch (e) { setErr(errMsg(e)) }
  }

  return (
    <AdminScreen title={task ? 'Editar tarea' : 'Nueva tarea'} fallback="/admin/tareas"
      cta={<button type="button" className="btn block lg" disabled={admin.isPending} onClick={() => void save()}>{admin.isPending ? 'Guardando…' : 'Guardar'}</button>}>
      <div className="stack gap-20">
        <label className="stack gap-8">
          <span className="field-label">Nombre</span>
          <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Lavar la loza" autoComplete="off" enterKeyHint="done" />
        </label>

        <fieldset className="stack gap-8" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="field-label" style={{ marginBottom: 8 }}>Ícono</legend>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(56px, 1fr))', gap: 10 }}>
            {TASK_ICONS.map((ic) => (
              <button key={ic} type="button" aria-label={`Ícono ${ic}`} aria-pressed={icon === ic} onClick={() => { haptic(); setIcon(ic) }}
                style={{ height: 56, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  border: `2px solid ${icon === ic ? 'var(--sec-d)' : 'var(--line)'}`, background: icon === ic ? 'var(--sec)' : '#fff',
                  boxShadow: `0 3px 0 ${icon === ic ? 'var(--sec-d)' : 'var(--line)'}`, color: icon === ic ? 'var(--sec-ink)' : 'var(--ink)' }}>
                <Icon name={ic} size={26} stroke={2.6} />
              </button>
            ))}
          </div>
        </fieldset>

        <div className="stack gap-8">
          <span className="field-label">Puntaje</span>
          <Stepper label="Puntos" value={points} min={1} max={1000} onChange={setPoints} />
          {task && points !== task.points && <span className="t-cap">Los registros anteriores conservan sus puntos.</span>}
        </div>

        <div className="stack gap-10">
          <span className="field-label">Detalles que se preguntan</span>
          {fields.length === 0 && <p className="t-cap">Sin detalles: se registra con un toque.</p>}
          {fields.map((f, i) => (
            <div key={f.key} className="card stack gap-8" style={{ padding: 12 }}>
              <div className="row gap-8">
                <span className="pill">{KIND_LABEL[f.kind]}</span>
                <span className="grow" />
                <MoveButtons index={i} count={fields.length} name={f.label || KIND_LABEL[f.kind]} onMove={(to) => setFields(move(fields, i, to))} />
                <button type="button" className="iconbtn" style={{ width: 44, height: 44 }} aria-label="Quitar detalle"
                  onClick={() => { haptic(); setFields(fields.filter((x) => x.key !== f.key)) }}><Icon name="close" size={18} /></button>
              </div>
              <input className="input" value={f.label} maxLength={60} aria-label="Pregunta"
                placeholder={f.kind === 'yesno' ? '¿Pusiste bolsa nueva?' : f.kind === 'choice' ? '¿Cuántas bolsas?' : 'Pregunta'}
                onChange={(e) => patch(f.key, { label: e.target.value })} />
              {f.kind === 'yesno' && (
                <div className="stack gap-8">
                  <span className="t-cap">Puntos extra si responde «Sí» (0 = no cambia el puntaje)</span>
                  <Stepper label="Puntos extra por Sí" value={f.yes_points} min={-100} max={100} onChange={(v) => patch(f.key, { yes_points: v })} />
                </div>
              )}
              {f.kind === 'choice' && (
                <div className="stack gap-8">
                  <span className="t-cap">Opciones y puntos que suman (o restan) a la tarea</span>
                  {f.options.map((o, j) => (
                    <div key={o.id} className="stack gap-8" style={{ borderTop: j ? '2px solid var(--line)' : 0, paddingTop: j ? 8 : 0 }}>
                      <div className="row gap-8">
                        <input className="input grow" value={o.label} maxLength={40} aria-label={`Opción ${j + 1}`} placeholder={`Opción ${j + 1}`}
                          onChange={(e) => patch(f.key, { options: f.options.map((x) => x.id === o.id ? { ...x, label: e.target.value } : x) })} />
                        <button type="button" className="iconbtn" style={{ width: 44, height: 44 }} aria-label="Quitar opción"
                          disabled={f.options.length <= 2}
                          onClick={() => { haptic(); patch(f.key, { options: f.options.filter((x) => x.id !== o.id) }) }}><Icon name="close" size={18} /></button>
                      </div>
                      <Stepper label={`Puntos de ${o.label || `opción ${j + 1}`}`} value={o.points} min={-100} max={100}
                        onChange={(v) => patch(f.key, { options: f.options.map((x) => x.id === o.id ? { ...x, points: v } : x) })} />
                    </div>
                  ))}
                  {f.options.length < 8 && (
                    <button type="button" className="btn ghost sm" onClick={() => { haptic(); patch(f.key, { options: [...f.options, newOption()] }) }}>
                      <Icon name="plus" size={18} /> Agregar opción</button>
                  )}
                </div>
              )}
            </div>
          ))}
          <div className="chips" role="group" aria-label="Agregar detalle">
            <button type="button" className="chip" disabled={has('zone')} style={{ opacity: has('zone') ? .45 : 1 }} onClick={() => add('zone')}><Icon name="plus" size={18} /> Zona</button>
            <button type="button" className="chip" onClick={() => add('yesno')}><Icon name="plus" size={18} /> Sí / No</button>
            <button type="button" className="chip" onClick={() => add('choice')}><Icon name="plus" size={18} /> Opciones</button>
            <button type="button" className="chip" disabled={has('note')} style={{ opacity: has('note') ? .45 : 1 }} onClick={() => add('note')}><Icon name="plus" size={18} /> Nota</button>
          </div>
        </div>

        <ErrorText>{err}</ErrorText>

        {task && (
          <button type="button" className="btn danger block plain" onClick={() => { haptic(); archive.show() }}>Archivar tarea</button>
        )}
      </div>
      {task && (
        <ConfirmSheet name="archivar" title={`¿Archivar «${task.name}»?`} confirm="Archivar" danger
          body="Deja de aparecer para registrar. El historial y los puntos ya ganados no cambian. Puedes restaurarla desde la lista."
          onConfirm={async () => {
            await admin.mutateAsync(() => supabase.from('tasks').update({ archived: true }).eq('id', task.id))
            setTimeout(back, 300)
          }} />
      )}
    </AdminScreen>
  )
}
