import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAdmin, useAdminList, useHousehold, usePacks, useProfiles } from '../../lib/data'
import { haptic, useGo, useKeyboardInset, withTransition } from '../../lib/native'
import { errMsg, supabase } from '../../lib/supabase'
import type { ChoiceOption, FieldKind, Pack, Task, TaskField, TaskPack } from '../../lib/types'
import { dec, effort, pgRound, pointsRange, signed, taskItems, type Quantities } from '../../lib/points'
import { perStandard, plural, qtyText, scaleOf, standardOf } from '../../lib/packs'
import { toEmoji } from '../../lib/emoji'
import { Icon, TaskTile } from '../../components/Icon'
import { ConfirmSheet, ErrorText, MoveButtons, move } from '../../components/Kit'
import { Sheet, useSheet } from '../../components/Sheet'
import { Keypad, type PadConfig } from '../../components/Keypad'
import { Counter } from '../../components/Qty'
import { EmojiField } from '../../components/EmojiPicker'
import { AdminScreen, useShortcut, useWide } from './common'
import { Splash } from '../Start'

// =====================================================================
// Editor de tareas (v1.9): resumen corto + subpantallas.
// En el teléfono cada subpantalla es una entrada de historial (?vista=), así
// "volver" regresa al resumen; en escritorio vive dentro del panel lateral.
// =====================================================================

export const EFFORTS = [
  { label: 'Rápida', points: 5, time: 'Menos de 5 min' },
  { label: 'Normal', points: 10, time: '5 a 15 min' },
  { label: 'Larga', points: 20, time: '15 a 45 min' },
  { label: 'Pesada', points: 40, time: 'Más de 45 min' },
]
const effortName = (p: number) => EFFORTS.find((e) => e.points === p)?.label

interface QField { key: string; id: string | null; kind: 'yesno' | 'choice'; label: string; yes_points: number; options: ChoiceOption[] }
interface Extra { id: string | null; label: string }
export interface DPack {
  pack_id: string; mode: 'anchor' | 'scale'; scale: number; anchor: Quantities; anchor_points: number
  item_weights: Record<string, number>; excluded_items: string[]
}
interface Draft {
  name: string; icon: string; iconManual: boolean; points: number
  questions: QField[]; zone: Extra | null; note: Extra | null; packs: DPack[]
  /** Pack recién creado desde este borrador: se agrega cuando llega con el snapshot. */
  pendingPack?: string
}

/** Borradores guardados al salir a crear un pack (se recuperan una sola vez). */
// Caducan a los 10 minutos: si no se volvió al editor, abrir la tarea después
// debe mostrar lo que hay en el servidor, no un borrador viejo.
const stash = new Map<string, { draft: Draft; at: number }>()
const STASH_MS = 10 * 60_000
function takeStash(key: string) {
  const s = stash.get(key)
  stash.delete(key)
  return s && Date.now() - s.at < STASH_MS ? s.draft : undefined
}
export function stashPendingPack(key: string, packId: string) {
  const s = stash.get(key)
  if (s) s.draft.pendingPack = packId
}
/** Escritorio: tarea que estaba abierta al salir a crear un pack (para reabrirla al volver). */
let deskReturn: string | null = null
export function takeDeskReturn() {
  const k = deskReturn
  deskReturn = null
  return k && stash.has(k) ? k : null
}

const newOption = (label = ''): ChoiceOption => ({ id: crypto.randomUUID().replace(/-/g, '').slice(0, 12), label, points: 0 })

function fromTask(task?: Task): Draft {
  const fs = task?.task_fields ?? []
  const z = fs.find((f) => f.kind === 'zone')
  const n = fs.find((f) => f.kind === 'note')
  return {
    name: task?.name ?? '', icon: task ? toEmoji(task.icon) : '🧹', iconManual: !!task, points: task?.points ?? 10,
    questions: fs.filter((f): f is TaskField & { kind: 'yesno' | 'choice' } => f.kind === 'yesno' || f.kind === 'choice')
      .map((f) => ({ key: f.id, id: f.id, kind: f.kind, label: f.label, yes_points: f.yes_points ?? 0, options: (f.options ?? []).map((o) => ({ ...o })) })),
    zone: z ? { id: z.id, label: z.label } : null,
    note: n ? { id: n.id, label: n.label } : null,
    packs: (task?.task_packs ?? []).map((tp) => ({
      pack_id: tp.pack_id, mode: tp.anchor ? 'anchor' : 'scale', scale: Number(tp.scale),
      anchor: tp.anchor ?? {}, anchor_points: tp.anchor_points ?? 10,
      item_weights: { ...tp.item_weights }, excluded_items: [...(tp.excluded_items ?? [])],
    })),
  }
}

/** Un pack nuevo en la tarea: ejemplo con 10 del ítem estándar = 10 puntos. */
export function defaultDPack(pack: Pack): DPack {
  const std = standardOf(pack) ?? pack.items[0]
  const n = std ? Math.min(10, std.max_qty) : 0
  return { pack_id: pack.id, mode: 'anchor', scale: 1, anchor: std ? { [std.id]: n } : {}, anchor_points: n || 10, item_weights: {}, excluded_items: [] }
}

const asTaskPack = (dp: DPack, taskId: string, i: number): TaskPack => ({
  task_id: taskId, pack_id: dp.pack_id, scale: dp.scale, sort_order: i,
  anchor: dp.mode === 'anchor' ? dp.anchor : null, anchor_points: dp.mode === 'anchor' ? dp.anchor_points : null,
  item_weights: dp.item_weights, excluded_items: dp.excluded_items,
})

/** El borrador como una tarea, para reutilizar las mismas fórmulas que Registrar. */
function asTask(d: Draft, packs: Pack[] | undefined, id = 'draft'): Task {
  const fields: TaskField[] = d.questions.map((q, i) => ({ id: q.key, task_id: id, kind: q.kind, label: q.label, sort_order: i, options: q.options, yes_points: q.yes_points }))
  const task_packs = d.packs.map((dp, i) => {
    const tp = asTaskPack(dp, id, i)
    return { ...tp, scale: scaleOf(tp, packs?.find((p) => p.id === dp.pack_id)) }
  })
  return { id, name: d.name, icon: d.icon, points: d.points, sort_order: 0, archived: false, task_fields: fields, task_packs }
}

function payload(d: Draft) {
  const fields: unknown[] = []
  if (d.zone) fields.push({ id: d.zone.id, kind: 'zone', label: d.zone.label || '¿En qué parte de la casa?' })
  for (const q of d.questions) fields.push({ id: q.id, kind: q.kind, label: q.label.trim(), yes_points: q.kind === 'yesno' ? q.yes_points : 0,
    options: q.kind === 'choice' ? q.options.map((o) => ({ id: o.id, label: o.label.trim(), points: o.points })) : [] })
  if (d.note) fields.push({ id: d.note.id, kind: 'note', label: d.note.label || 'Nota' })
  const packs = d.packs.map((dp) => dp.mode === 'anchor'
    ? { pack_id: dp.pack_id, scale: dp.scale, anchor: cleanAnchor(dp), anchor_points: dp.anchor_points, item_weights: dp.item_weights, excluded_items: dp.excluded_items }
    : { pack_id: dp.pack_id, scale: dp.scale, anchor: null, anchor_points: null, item_weights: dp.item_weights, excluded_items: dp.excluded_items })
  return { p_name: d.name.trim(), p_icon: d.icon, p_points: d.points, p_fields: fields, p_packs: packs }
}
const cleanAnchor = (dp: DPack) => Object.fromEntries(Object.entries(dp.anchor).filter(([k, v]) => v > 0 && !dp.excluded_items.includes(k)))

function validate(d: Draft, packs: Pack[] | undefined): string | null {
  if (!d.name.trim()) return 'Escribe el nombre de la tarea.'
  if (d.questions.some((q) => !q.label.trim())) return 'Escribe el texto de cada pregunta.'
  if (d.questions.some((q) => q.kind === 'choice' && (q.options.length < 2 || q.options.some((o) => !o.label.trim()))))
    return 'Cada pregunta con opciones necesita al menos 2 opciones con texto.'
  if (!d.packs.length && (d.points < 1 || d.points > 1000)) return 'El puntaje debe estar entre 1 y 1000.'
  for (const dp of d.packs) {
    const pack = packs?.find((p) => p.id === dp.pack_id)
    const items = taskItems(asTaskPack(dp, '', 0), pack)
    if (!items.length) return `El pack ${pack?.name ?? ''} necesita al menos un ítem en esta tarea.`
    if (dp.mode === 'anchor' && effort(items, cleanAnchor(dp)) <= 0) return `El ejemplo del pack ${pack?.name ?? ''} necesita al menos una cantidad.`
    if (dp.mode === 'scale' && !(dp.scale > 0)) return `La escala del pack ${pack?.name ?? ''} debe ser mayor que 0.`
  }
  return null
}

// ---------------------------------------------------------------------
// Subpantallas: ?vista= en el teléfono, pila local en escritorio.
// ---------------------------------------------------------------------

function useViews(local: boolean) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [stack, setStack] = useState<string[]>([])
  const urlView = params.get('vista')
  const open = useCallback((v: string) => {
    haptic()
    if (local) { setStack((s) => [...s, v]); return }
    const p = new URLSearchParams(location.search); p.set('vista', v)
    withTransition('push', () => {
      navigate({ pathname: location.pathname, search: p.toString() }, { state: { vista: ((location.state as { vista?: number } | null)?.vista ?? 0) + 1 } })
      window.scrollTo(0, 0)
    })
  }, [local, navigate, location])
  const close = useCallback(() => {
    if (local) { setStack((s) => s.slice(0, -1)); return }
    if ((location.state as { vista?: number } | null)?.vista) withTransition('pop', () => navigate(-1))
    else {
      const p = new URLSearchParams(location.search); p.delete('vista')
      navigate({ pathname: location.pathname, search: p.toString() }, { replace: true })
    }
  }, [local, navigate, location])
  /** Cuántas subpantallas hay apiladas (para volver de todas al terminar de crear). */
  const depth = local ? stack.length : (location.state as { vista?: number } | null)?.vista ?? 0
  return { view: local ? stack[stack.length - 1] ?? null : urlView, open, close, depth, reset: () => setStack([]) }
}

/** Marco de cada pantalla del editor: AdminScreen en el teléfono, tarjeta del panel en escritorio. */
function Frame({ embedded, title, right, onBack, cta, children }: {
  embedded: boolean; title: string; right?: ReactNode; onBack?: () => void; cta?: ReactNode; children: ReactNode
}) {
  const location = useLocation()
  if (!embedded) return <AdminScreen title={title} right={right} cta={cta} fallback={onBack ? location.pathname : '/admin/tareas'}>{children}</AdminScreen>
  return (
    <section className="card desk-panel stack gap-16" style={{ padding: 20 }} aria-label={title}>
      <div className="row gap-8">
        {onBack && <button type="button" className="iconbtn" aria-label="Volver" onClick={onBack}><Icon name="back" size={20} /></button>}
        <h2 className="t-lg grow">{title}</h2>
        {right}
      </div>
      {children}
      {cta}
    </section>
  )
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => { haptic(); onChange(!on) }} />
}

const Chev = () => <span className="chev"><Icon name="next" size={16} /></span>

// ---------------------------------------------------------------------
// Entrada desde la ruta (teléfono)
// ---------------------------------------------------------------------

export function AdminTaskEditor() {
  const { id } = useParams()
  const { data } = useAdminList<Task>('tasks')
  if (id === 'nueva') return <TaskForm key="nueva" />
  if (!data) return <Splash />
  const task = data.find((t) => t.id === id)
  if (!task) return <Navigate to="/admin/tareas" replace />
  return <TaskForm key={task.id} task={task} />
}

export function TaskForm({ task, embedded = false, onDone }: { task?: Task; embedded?: boolean; onDone?: (id?: string) => void }) {
  useKeyboardInset()
  const stashKey = task?.id ?? 'nueva'
  const [d, setD] = useState<Draft>(() => takeStash(stashKey) ?? fromTask(task))
  const { data: packs } = usePacks()
  const { data: all } = useAdminList<Task>('tasks')
  const { data: house } = useHousehold()
  const { data: profiles } = useProfiles()
  const admin = useAdmin()
  const go = useGo()
  const navigate = useNavigate()
  const wide = useWide()
  const v = useViews(embedded)
  const pad = useSheet('teclado')
  const addPack = useSheet('agregar-pack')
  const [padCfg, setPadCfg] = useState<PadConfig | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [kind, setKind] = useState<'fixed' | 'qty'>(d.packs.length ? 'qty' : 'fixed')
  const archive = useSheet('archivar')
  const creating = !task

  const set = (ch: Partial<Draft>) => setD((o) => ({ ...o, ...ch }))
  const onIcon = useCallback((e: string, m: boolean) => setD((o) => ({ ...o, icon: e, iconManual: m })), [])
  const openPad = (cfg: PadConfig) => { setPadCfg(cfg); pad.show() }
  const simple = d.packs.length === 0
  const asT = useMemo(() => asTask(d, packs, task?.id), [d, packs, task?.id])
  const range = pointsRange(asT, packs)
  const others = (all ?? []).filter((t) => !t.archived && t.id !== task?.id)

  // Pack creado desde este borrador: agregarlo cuando ya está en la caché
  useEffect(() => {
    if (!d.pendingPack || !packs) return
    const p = packs.find((x) => x.id === d.pendingPack)
    if (p) setD((o) => ({ ...o, pendingPack: undefined, packs: o.packs.some((x) => x.pack_id === p.id) ? o.packs : [...o.packs, defaultDPack(p)] }))
  }, [d.pendingPack, packs])

  const similar = (pts: number) => {
    const s = others.filter((t) => !(t.task_packs ?? []).length).sort((a, b) => Math.abs(a.points - pts) - Math.abs(b.points - pts)).slice(0, 3)
    return s
  }
  const sameAs = (pts: number) => {
    const eq = others.find((t) => !(t.task_packs ?? []).length && t.points === pts)
    return eq ? <>Igual que <b>{eq.name}</b>.</> : null
  }

  const save = async (dup = false) => {
    const bad = validate(d, packs)
    if (bad) { setErr(bad); return }
    setErr(null); haptic()
    try {
      const p = payload(d)
      if (dup) {
        p.p_name = `${d.name.trim()} (copia)`.slice(0, 40)
        p.p_fields = p.p_fields.map((f) => ({ ...(f as object), id: null }))
      }
      const id = await admin.mutateAsync(() => supabase.rpc('save_task', { p_task: dup ? null : task?.id ?? null, ...p })) as string
      if (embedded) { v.reset(); onDone?.(id); return }
      if (dup || creating) {
        // Volver de las subpantallas de creación y abrir el editor de la tarea nueva en su lugar
        const steps = v.depth
        const open = () => navigate(`/admin/tareas/${id}`, { replace: true })
        if (steps > 0) {
          window.addEventListener('popstate', () => setTimeout(open, 0), { once: true })
          navigate(-steps)
        } else if (dup) go(`/admin/tareas/${id}`)
        else open()
        return
      }
      onDone ? onDone(id) : navigate(-1 - v.depth)
    } catch (e) { setErr(errMsg(e)) }
  }
  const saveRef = useRef(save); saveRef.current = save
  useShortcut('s', useCallback(() => { void saveRef.current() }, []), { mod: true, enabled: wide })

  const toPackCreation = () => {
    stash.set(stashKey, { draft: d, at: Date.now() })
    if (embedded) deskReturn = stashKey
    go('/admin/packs/nuevo', { state: { returnTo: stashKey } })
  }

  const saveBtn = (label = 'Guardar') => (
    <button type="button" className="btn sm" style={{ width: 'auto', padding: '0 16px' }} disabled={admin.isPending} onClick={() => void save()}>
      {admin.isPending ? 'Guardando…' : label}</button>
  )
  const keypad = <Keypad open={pad.open} config={padCfg} onClose={pad.hide} />

  // ----- subpantallas -----
  const view = v.view
  const [vname, varg] = (view ?? '').split(':')

  if (vname === 'nombre') {
    return (
      <Frame embedded={embedded} title="Nombre e ícono" onBack={v.close}
        right={<button type="button" className="btn ghost sm plain" onClick={v.close}>Listo</button>}>
        <NameBlock d={d} set={set} onIcon={onIcon} />
        <p className="t-cap">El ícono solo ayuda a reconocerla rápido en Registrar.</p>
      </Frame>
    )
  }

  if (vname === 'puntaje') {
    return (
      <Frame embedded={embedded} title="Puntaje" onBack={v.close}>
        <ScoreTable d={d} set={set} openPad={openPad} sameAs={sameAs} />
        <div className="card stack gap-6" style={{ padding: 14, background: 'var(--line-soft)', borderColor: 'transparent' }}>
          <div className="row"><span className="t-md grow">Se gana entre</span><b className="num t-md">{range.min} y {range.max} pts</b></div>
          <MultRow range={range} house={house} profiles={profiles} />
        </div>
        <p className="ios-foot">Si cambias la base, todo sube o baja igual. Nunca se registra menos de 1 punto.</p>
        {keypad}
      </Frame>
    )
  }

  if (vname === 'pregunta') {
    const q = d.questions.find((x) => x.key === varg)
    if (!q) return <Navigate to="." replace />
    return (
      <Frame embedded={embedded} title="Pregunta" onBack={v.close}
        right={<button type="button" className="btn ghost sm plain" onClick={v.close}>Listo</button>}>
        <QuestionEditor q={q} simple={simple} base={d.points} openPad={openPad}
          onChange={(ch) => set({ questions: d.questions.map((x) => x.key === q.key ? { ...x, ...ch } : x) })}
          onRemove={() => { set({ questions: d.questions.filter((x) => x.key !== q.key) }); v.close() }} />
        {keypad}
      </Frame>
    )
  }

  if (vname === 'pack' || vname === 'ancla') {
    const dp = d.packs.find((x) => x.pack_id === varg)
    const pack = packs?.find((p) => p.id === varg)
    if (!dp || !pack) return packs ? <Navigate to="." replace /> : <Splash />
    const patch = (ch: Partial<DPack>) => set({ packs: d.packs.map((x) => x.pack_id === dp.pack_id ? { ...x, ...ch } : x) })
    if (vname === 'ancla') {
      return (
        <Frame embedded={embedded} title="Registro típico" onBack={v.close}
          right={<button type="button" className="btn ghost sm plain" onClick={v.close}>Listo</button>}>
          <AnchorEditor dp={dp} pack={pack} taskName={d.name} patch={patch} similar={similar} />
        </Frame>
      )
    }
    return (
      <Frame embedded={embedded} title={`Pack ${pack.name} en esta tarea`} onBack={v.close}>
        <TaskPackEditor dp={dp} pack={pack} patch={patch} openAnchor={() => v.open(`ancla:${pack.id}`)} others={others}
          onRemove={() => { set({ packs: d.packs.filter((x) => x.pack_id !== dp.pack_id) }); v.close() }} />
      </Frame>
    )
  }

  // ----- creación: pasos 2 y 3 -----
  if (vname === 'paso2') {
    const usable = packs?.filter((p) => !p.archived) ?? []
    const uses = (pid: string) => (all ?? []).filter((t) => !t.archived && (t.task_packs ?? []).some((tp) => tp.pack_id === pid)).length
    const chosen = d.packs[0]?.pack_id
    return (
      <Frame embedded={embedded} title="Nueva tarea" onBack={v.close} right={<span className="t-cap">2 de 3</span>}
        cta={<button type="button" className="btn block lg" disabled={kind === 'qty' && !chosen}
          onClick={() => { if (kind === 'fixed') set({ packs: [], points: d.points || 10 }); v.open('paso3') }}>Continuar</button>}>
        <h2 className="t-lg">¿Cómo se calculan sus puntos?</h2>
        <div className="stack gap-10">
          <button type="button" className="choice-card" aria-pressed={kind === 'fixed'} onClick={() => { haptic(); setKind('fixed') }}>
            <span className="emoji" style={{ fontSize: 30 }}>🎯</span>
            <span className="stack gap-6"><span className="t-md">Puntaje fijo</span>
              <span className="t-cap">Siempre da lo mismo. Puedes agregar preguntas Sí/No o de opciones.</span>
              <span className="t-cap">Ej.: Hacer la cama, 8 pts</span></span>
          </button>
          <button type="button" className="choice-card" aria-pressed={kind === 'qty'} onClick={() => { haptic(); setKind('qty') }}>
            <span className="emoji" style={{ fontSize: 30 }}>🔢</span>
            <span className="stack gap-6"><span className="t-md">Según cantidades</span>
              <span className="t-cap">Al registrar se cuenta cuánto se hizo, con un pack de ítems.</span>
              <span className="t-cap">Ej.: Lavar la loza: platos, ollas, vasos</span></span>
          </button>
        </div>
        {kind === 'qty' && <>
          <p className="ios-cap">Pack</p>
          <div className="ios-group">
            {usable.map((p) => (
              <button key={p.id} type="button" className="ios-row" aria-pressed={chosen === p.id}
                onClick={() => { haptic(); set({ packs: [defaultDPack(p)], points: 0 }) }}>
                <span className="emoji" style={{ fontSize: 26 }}>{p.icon}</span>
                <span className="stack grow" style={{ gap: 2 }}><span className="t-sm">{p.name}</span>
                  <span className="t-cap">{p.items.filter((i) => !i.archived).length} ítems · usado en {uses(p.id)} {uses(p.id) === 1 ? 'tarea' : 'tareas'}</span></span>
                {chosen === p.id && <Icon name="check" size={22} stroke={3.2} color="var(--prim-d)" />}
              </button>
            ))}
            <button type="button" className="ios-row" style={{ color: 'var(--sec-d)', fontWeight: 800 }} onClick={toPackCreation}>
              <Icon name="plus" size={20} stroke={3} /> Crear un pack nuevo</button>
          </div>
        </>}
      </Frame>
    )
  }

  if (vname === 'paso3') {
    const dp = d.packs[0]
    const pack = dp && packs?.find((p) => p.id === dp.pack_id)
    const cta = <button type="button" className="btn block lg" disabled={admin.isPending} onClick={() => void save()}>{admin.isPending ? 'Creando…' : 'Crear tarea'}</button>
    if (dp && pack) {
      const patch = (ch: Partial<DPack>) => set({ packs: d.packs.map((x) => x.pack_id === dp.pack_id ? { ...x, ...ch } : x) })
      return (
        <Frame embedded={embedded} title="Nueva tarea" onBack={v.close} right={<span className="t-cap">3 de 3</span>} cta={cta}>
          <AnchorEditor dp={dp} pack={pack} taskName={d.name} patch={patch} similar={similar} />
          <ErrorText>{err}</ErrorText>
        </Frame>
      )
    }
    const custom = !EFFORTS.some((e) => e.points === d.points)
    const sim = similar(d.points)
    return (
      <Frame embedded={embedded} title="Nueva tarea" onBack={v.close} right={<span className="t-cap">3 de 3</span>} cta={cta}>
        <h2 className="t-lg">¿Cuánto esfuerzo es?</h2>
        <div className="stack gap-10">
          {EFFORTS.map((e) => (
            <button key={e.points} type="button" className="choice-card" aria-pressed={d.points === e.points} style={{ alignItems: 'center' }}
              onClick={() => { haptic(); set({ points: e.points }) }}>
              <span className="t-md grow">{e.label}</span>
              <span className="t-cap">{e.time}</span>
              <span className="num t-md" style={{ minWidth: 64, textAlign: 'right' }}>{e.points} pts</span>
            </button>
          ))}
          <button type="button" className="choice-card" aria-pressed={custom} style={{ alignItems: 'center' }}
            onClick={() => openPad({ title: 'Otro número', value: d.points, min: 1, max: 1000, hint: sameAs, onDone: (n) => set({ points: n }) })}>
            <span className="t-md grow">Otro número</span>{custom && <span className="num t-md">{d.points} pts</span>}
          </button>
        </div>
        {sim.length > 0 && <p className="t-cap">Tareas parecidas: {sim.map((t, i) => <span key={t.id}>{i ? ' · ' : ''}{t.name} <b className="num">{t.points}</b></span>)}</p>}
        <ErrorText>{err}</ErrorText>
        {keypad}
      </Frame>
    )
  }

  // ----- creación: paso 1 -----
  if (creating) {
    return (
      <Frame embedded={embedded} title="Nueva tarea" right={<span className="t-cap">1 de 3</span>}
        cta={<button type="button" className="btn block lg" disabled={!d.name.trim()} onClick={() => v.open('paso2')}>Continuar</button>}>
        <h2 className="t-lg">¿Qué tarea es?</h2>
        <NameBlock d={d} set={set} onIcon={onIcon} />
        <p className="t-cap">La sugerencia cambia mientras escribes. Si eliges uno a mano, ya no se reemplaza.</p>
      </Frame>
    )
  }

  // ----- resumen -----
  const fieldText = (q: QField) => q.kind === 'yesno'
    ? (q.yes_points ? `Sí ${signed(q.yes_points)}` : 'Sí / No')
    : `${q.options.length} opciones`
  const addQuestion = () => {
    const q: QField = { key: crypto.randomUUID(), id: null, kind: 'yesno', label: '', yes_points: 0, options: [] }
    set({ questions: [...d.questions, q] })
    v.open(`pregunta:${q.key}`)
  }
  const anchorPack = d.packs.find((x) => x.mode === 'anchor')
  const anchorPackObj = anchorPack && packs?.find((p) => p.id === anchorPack.pack_id)

  return (
    <Frame embedded={embedded} title={embedded ? d.name || 'Tarea' : 'Editar tarea'} right={saveBtn()}>
      <button type="button" className="card tap row gap-12" style={{ padding: 12, textAlign: 'left' }} onClick={() => v.open('nombre')}>
        <TaskTile icon={d.icon} seed={task!.id} size={56} radius={18} />
        <span className="stack grow" style={{ gap: 2 }}>
          <span className="t-md">{d.name || 'Sin nombre'}</span>
          <span className="t-cap">{simple ? 'Toca para cambiar nombre o ícono' : 'Según cantidades'}</span>
        </span>
        <Chev />
      </button>

      {simple ? <>
        <p className="ios-cap">Puntaje</p>
        <div className="ios-group">
          <button type="button" className="ios-row" onClick={() => v.open('puntaje')}>
            <span className="grow">Cuánto da</span>
            <span className="val num">{range.min === range.max ? `${range.min} pts` : `${range.min} a ${range.max} pts`}</span><Chev />
          </button>
        </div>
        <p className="ios-foot">Base {d.points}{effortName(d.points) ? ` (${effortName(d.points)})` : ''}.{range.min !== range.max
          ? ` Según las respuestas, de ${signed(range.min - d.points) || '0'} a ${signed(range.max - d.points) || '0'}.` : ''}</p>
      </> : <>
        <div className="card stack gap-6" style={{ padding: 14, marginTop: 16 }}>
          <div className="row"><span className="t-md grow">Registro típico</span>
            <b className="num t-md">{anchorPack ? `${anchorPack.anchor_points + (d.points)} pts` : '–'}</b></div>
          <span className="t-cap">{anchorPack && anchorPackObj ? `${cap(qtyText(anchorPackObj.items, cleanAnchor(anchorPack)))}. ` : ''}Rango: de {range.min} a {range.max} pts.</span>
        </div>
        <p className="ios-cap">Qué se cuenta</p>
        <div className="ios-group">
          {d.packs.map((dp) => {
            const pack = packs?.find((p) => p.id === dp.pack_id)
            const tp = asTaskPack(dp, '', 0)
            const n = taskItems(tp, pack).length
            return (
              <button key={dp.pack_id} type="button" className="ios-row" onClick={() => v.open(`pack:${dp.pack_id}`)}>
                <span className="emoji" style={{ fontSize: 26 }}>{pack?.icon ?? '📦'}</span>
                <span className="stack grow" style={{ gap: 2 }}><span className="t-sm">Pack {pack?.name ?? '…'}</span>
                  <span className="t-cap">{n} de {pack?.items.filter((i) => !i.archived).length ?? 0} ítems · {perStandard(scaleOf(tp, pack), pack)}</span></span>
                <Chev />
              </button>
            )
          })}
          <button type="button" className="ios-row" style={{ color: 'var(--sec-d)', fontWeight: 800 }} onClick={() => { haptic(); addPack.show() }}>
            <Icon name="plus" size={20} stroke={3} /> Agregar otro pack</button>
        </div>
      </>}

      <p className="ios-cap">{simple ? 'Preguntas al registrar' : 'Además'}</p>
      <div className="ios-group">
        {!simple && (
          <button type="button" className="ios-row" onClick={() => openPad({ title: 'Base fija', sub: 'Se suma siempre, aparte de las cantidades.', value: d.points, min: 0, max: 1000, onDone: (n) => set({ points: n }) })}>
            <span className="grow">Base fija</span><span className="val num">{d.points} pts</span><Chev />
          </button>
        )}
        {d.questions.map((q, i) => (
          <div key={q.key} className="ios-row" style={{ paddingRight: 6 }}>
            <button type="button" className="row gap-8 grow" style={{ minHeight: 44, textAlign: 'left' }} onClick={() => v.open(`pregunta:${q.key}`)}>
              <span className="grow">{q.label || 'Pregunta sin texto'}</span><span className="val">{fieldText(q)}</span>
            </button>
            {d.questions.length > 1
              ? <MoveButtons index={i} count={d.questions.length} name={q.label} onMove={(to) => set({ questions: move(d.questions, i, to) })} />
              : <Chev />}
          </div>
        ))}
        <button type="button" className="ios-row" style={{ color: 'var(--sec-d)', fontWeight: 800 }} onClick={addQuestion}>
          <Icon name="plus" size={20} stroke={3} /> {simple ? 'Agregar pregunta' : 'Agregar pregunta Sí/No u opciones'}</button>
      </div>

      <p className="ios-cap">También</p>
      <div className="ios-group">
        <div className="ios-row"><span className="grow">Preguntar la zona</span>
          <Switch on={!!d.zone} label="Preguntar la zona" onChange={(on) => set({ zone: on ? { id: fromTask(task).zone?.id ?? null, label: '¿En qué parte de la casa?' } : null })} /></div>
        <div className="ios-row"><span className="grow">Permitir una nota</span>
          <Switch on={!!d.note} label="Permitir una nota" onChange={(on) => set({ note: on ? { id: fromTask(task).note?.id ?? null, label: 'Nota' } : null })} /></div>
        {simple && (
          <button type="button" className="ios-row" onClick={() => { haptic(); addPack.show() }}>
            <span className="grow">Contar cantidades con un pack</span><Chev /></button>
        )}
      </div>
      <p className="ios-foot">La zona y la nota no cambian los puntos.</p>

      <ErrorText>{err}</ErrorText>
      {task?.points !== d.points && !creating && <p className="t-cap">Los registros anteriores conservan sus puntos.</p>}

      <div className="grid2" style={{ marginTop: 20 }}>
        <button type="button" className="btn white plain" disabled={admin.isPending} onClick={() => void save(true)}>Duplicar</button>
        <button type="button" className="btn danger plain" onClick={() => { haptic(); archive.show() }}>Archivar</button>
      </div>

      <Sheet open={addPack.open} onClose={addPack.hide} label="Agregar pack">
        <div className="stack gap-12">
          <h2 className="t-lg">Agregar pack</h2>
          <p className="t-cap">Al registrar se cuentan sus ítems. Los puntos fijos y las preguntas se mantienen.</p>
          <div className="ios-group">
            {(packs ?? []).filter((p) => !p.archived && !d.packs.some((x) => x.pack_id === p.id)).map((p) => (
              <button key={p.id} type="button" className="ios-row" onClick={() => {
                haptic(); set({ packs: [...d.packs, defaultDPack(p)], points: simple ? 0 : d.points }); addPack.hide()
                setTimeout(() => v.open(`pack:${p.id}`), 320)
              }}>
                <span className="emoji" style={{ fontSize: 26 }}>{p.icon}</span>
                <span className="stack grow" style={{ gap: 2 }}><span className="t-sm">{p.name}</span>
                  <span className="t-cap">{p.items.filter((i) => !i.archived).map((i) => i.name).join(', ')}</span></span>
              </button>
            ))}
            <button type="button" className="ios-row" style={{ color: 'var(--sec-d)', fontWeight: 800 }} onClick={() => { addPack.hide(); setTimeout(toPackCreation, 320) }}>
              <Icon name="plus" size={20} stroke={3} /> Crear un pack nuevo</button>
          </div>
        </div>
      </Sheet>
      {keypad}
      {task && (
        <ConfirmSheet name="archivar" title={`¿Archivar «${task.name}»?`} confirm="Archivar" danger
          body="Deja de aparecer para registrar. El historial y los puntos ya ganados no cambian. Puedes restaurarla desde la lista."
          onConfirm={async () => {
            await admin.mutateAsync(() => supabase.from('tasks').update({ archived: true }).eq('id', task.id))
            setTimeout(() => (onDone ? onDone() : navigate(-1)), 300)
          }} />
      )}
    </Frame>
  )
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

// ---------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------

function NameBlock({ d, set, onIcon }: { d: Draft; set: (ch: Partial<Draft>) => void; onIcon: (e: string, m: boolean) => void }) {
  return (
    <div className="stack gap-16">
      <label className="stack gap-8">
        <span className="field-label">Nombre</span>
        <input className="input" value={d.name} maxLength={40} onChange={(e) => set({ name: e.target.value })}
          placeholder="Lavar los platos" autoComplete="off" enterKeyHint="done"
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
      </label>
      <EmojiField name={d.name} value={d.icon} manual={d.iconManual} onChange={onIcon} />
    </div>
  )
}

function MultRow({ range, house, profiles }: { range: { min: number; max: number }; house: ReturnType<typeof useHousehold>['data']; profiles: ReturnType<typeof useProfiles>['data'] }) {
  const fm = Number(house?.featured_multiplier ?? 2)
  const pm = Math.max(1, ...(profiles ?? []).filter((p) => !p.archived).map((p) => Number(p.points_multiplier)))
  const top = pgRound(range.max * fm * pm)
  if (top === range.max) return null
  return <div className="row"><span className="t-cap grow">Con destacada o multiplicadores</span><span className="t-cap num">hasta {top}</span></div>
}

function Cell({ value, onClick, label, tone }: { value: ReactNode; onClick?: () => void; label: string; tone?: 'up' | 'down' }) {
  if (!onClick) return <span className="num-cell" aria-label={label} style={{ opacity: .6 }}>{value}</span>
  return <button type="button" className={`num-cell${tone ? ' ' + tone : ''}`} aria-label={label} onClick={onClick}>{value}</button>
}

/** Puntaje de una tarea simple: lo que se gana en total con cada respuesta. */
function ScoreTable({ d, set, openPad, sameAs }: { d: Draft; set: (ch: Partial<Draft>) => void; openPad: (c: PadConfig) => void; sameAs: (n: number) => ReactNode }) {
  const base = d.points
  const setQ = (key: string, ch: Partial<QField>) => set({ questions: d.questions.map((x) => x.key === key ? { ...x, ...ch } : x) })
  const total = (title: string, extra: number, onDone: (extra: number) => void) => openPad({
    title, value: base + extra, min: 1, max: Math.min(2000, base + 1000), base,
    hint: (v) => <>Base {base}, esta respuesta {v - base === 0 ? 'no cambia nada' : v > base ? `suma ${v - base}` : `resta ${base - v}`}. {sameAs(v)}</>,
    onDone: (v) => onDone(v - base),
  })
  const caption = (x: number) => x > 0 ? `+${x}` : x < 0 ? `Resta ${-x}` : ''
  return (
    <div className="stack gap-6">
      <p className="t-body mute">Escribe cuánto se gana en cada caso. Toca un número para cambiarlo.</p>
      <p className="ios-cap">Sin preguntas</p>
      <div className="ios-group">
        <div className="ios-row"><span className="grow">Base</span><span className="t-cap">{effortName(base) ?? ''}</span>
          <Cell value={base} label="Base" onClick={() => openPad({ title: 'Base', value: base, min: 1, max: 1000, hint: sameAs, onDone: (n) => set({ points: n }) })} /></div>
      </div>
      {d.questions.map((q) => (
        <div key={q.key}>
          <p className="ios-cap">{q.label || 'Pregunta sin texto'}</p>
          <div className="ios-group">
            {q.kind === 'yesno' ? <>
              <div className="ios-row"><span className="grow">Sí</span><span className="t-cap">{caption(q.yes_points)}</span>
                <Cell value={base + q.yes_points} label="Total con Sí" tone={q.yes_points > 0 ? 'up' : q.yes_points < 0 ? 'down' : undefined}
                  onClick={() => total(`${q.label} · Sí`, q.yes_points, (x) => setQ(q.key, { yes_points: x }))} /></div>
              <div className="ios-row"><span className="grow">No</span><Cell value={base} label="Total con No" /></div>
            </> : q.options.map((o) => (
              <div key={o.id} className="ios-row"><span className="grow">{o.label || 'Opción sin texto'}</span><span className="t-cap">{caption(o.points)}</span>
                <Cell value={base + o.points} label={`Total con ${o.label}`} tone={o.points > 0 ? 'up' : o.points < 0 ? 'down' : undefined}
                  onClick={() => total(`${q.label} · ${o.label}`, o.points, (x) => setQ(q.key, { options: q.options.map((y) => y.id === o.id ? { ...y, points: x } : y) }))} /></div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function QuestionEditor({ q, simple, base, openPad, onChange, onRemove }: {
  q: QField; simple: boolean; base: number; openPad: (c: PadConfig) => void; onChange: (ch: Partial<QField>) => void; onRemove: () => void
}) {
  const locked = q.id !== null
  const setKind = (k: FieldKind) => {
    if (locked || k === q.kind) return
    haptic()
    onChange(k === 'choice' ? { kind: 'choice', options: q.options.length >= 2 ? q.options : [newOption(), newOption()] } : { kind: 'yesno' })
  }
  // Tarea simple: se edita el total. Con cantidades: lo que suma la respuesta.
  const shown = (x: number) => simple ? base + x : (x === 0 ? '0' : signed(x))
  const edit = (title: string, x: number, done: (x: number) => void) => openPad(simple
    ? { title, value: base + x, min: 1, max: base + 1000, base, onDone: (v) => done(v - base) }
    : { title, sub: 'Lo que suma (o resta) esta respuesta, aparte de las cantidades.', value: x, min: -1000, max: 1000, onDone: done })
  return (
    <div className="stack gap-6">
      <label className="stack gap-8">
        <span className="field-label">Qué se pregunta</span>
        <input className="input" value={q.label} maxLength={60} autoComplete="off" enterKeyHint="done"
          placeholder={q.kind === 'yesno' ? '¿Usaste detergente nuevo?' : '¿Cuántas ollas?'}
          onChange={(e) => onChange({ label: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
      </label>
      <p className="ios-cap">Tipo de respuesta</p>
      <div className="seg" role="radiogroup" aria-label="Tipo de respuesta">
        {(['yesno', 'choice'] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={q.kind === k} disabled={locked && q.kind !== k}
            onClick={() => setKind(k)}>{k === 'yesno' ? 'Sí / No' : 'Varias opciones'}</button>
        ))}
      </div>
      {locked && <p className="ios-foot">Esta pregunta ya está guardada, así que no cambia de tipo. Para otro tipo, quítala y agrega una nueva.</p>}

      <p className="ios-cap">{q.kind === 'yesno' ? 'Respuestas' : 'Opciones'} <span style={{ float: 'right' }}>{simple ? 'Total' : 'Suma'}</span></p>
      <div className="ios-group">
        {q.kind === 'yesno' ? <>
          <div className="ios-row"><span className="grow">Sí</span>
            <Cell value={shown(q.yes_points)} label="Puntos con Sí" onClick={() => edit(`${q.label || 'Pregunta'} · Sí`, q.yes_points, (x) => onChange({ yes_points: x }))} /></div>
          <div className="ios-row"><span className="grow">No</span><Cell value={shown(0)} label="Puntos con No" /></div>
        </> : <>
          {q.options.map((o, j) => (
            <div key={o.id} className="ios-row" style={{ paddingRight: 6 }}>
              <input className="input grow" style={{ minWidth: 0 }} value={o.label} maxLength={40} aria-label={`Opción ${j + 1}`} placeholder={`Opción ${j + 1}`}
                onChange={(e) => onChange({ options: q.options.map((x) => x.id === o.id ? { ...x, label: e.target.value } : x) })} />
              <Cell value={shown(o.points)} label={`Puntos de ${o.label || `opción ${j + 1}`}`}
                onClick={() => edit(`${q.label || 'Pregunta'} · ${o.label || `Opción ${j + 1}`}`, o.points, (x) => onChange({ options: q.options.map((y) => y.id === o.id ? { ...y, points: x } : y) }))} />
              <MoveButtons index={j} count={q.options.length} name={o.label} onMove={(to) => onChange({ options: move(q.options, j, to) })} />
              <button type="button" className="iconbtn" style={{ width: 40, height: 40 }} aria-label="Quitar opción" disabled={q.options.length <= 2}
                onClick={() => { haptic(); onChange({ options: q.options.filter((x) => x.id !== o.id) }) }}><Icon name="close" size={16} /></button>
            </div>
          ))}
          {q.options.length < 8 && (
            <button type="button" className="ios-row" style={{ color: 'var(--sec-d)', fontWeight: 800 }}
              onClick={() => { haptic(); onChange({ options: [...q.options, newOption()] }) }}><Icon name="plus" size={20} stroke={3} /> Agregar opción</button>
          )}
        </>}
      </div>
      <p className="ios-foot">{simple ? 'Los puntos son lo que se gana en total con esa respuesta.' : 'Se suma al resultado de las cantidades; no se multiplica por la escala.'}</p>
      <button type="button" className="btn danger plain block" style={{ marginTop: 20 }} onClick={() => { haptic(); onRemove() }}>Quitar pregunta</button>
    </div>
  )
}

/** Pack dentro de una tarea: escala (ejemplo o número) e ítems que cuenta, con su peso. */
function TaskPackEditor({ dp, pack, patch, openAnchor, others, onRemove }: {
  dp: DPack; pack: Pack; patch: (ch: Partial<DPack>) => void; openAnchor: () => void; others: Task[]; onRemove: () => void
}) {
  const tp = asTaskPack(dp, '', 0)
  const items = taskItems(tp, pack)
  const scale = scaleOf(tp, pack)
  const std = standardOf(pack)
  const weightSheet = useSheet('peso')
  const [wItem, setWItem] = useState<string | null>(null)
  const [wText, setWText] = useState('')
  const [scaleText, setScaleText] = useState(dec(dp.scale, 3))
  const editing = pack.items.find((x) => x.id === wItem)
  const sharing = others.filter((t) => (t.task_packs ?? []).some((x) => x.pack_id === pack.id))
  return (
    <div className="stack gap-6">
      <p className="ios-cap">Escala de puntos</p>
      <div className="seg" role="radiogroup" aria-label="Cómo se fija la escala">
        <button type="button" role="radio" aria-checked={dp.mode === 'anchor'} onClick={() => { haptic(); patch({ mode: 'anchor' }) }}>Con un ejemplo</button>
        <button type="button" role="radio" aria-checked={dp.mode === 'scale'} onClick={() => { haptic(); patch({ mode: 'scale', scale: Number(scale.toFixed(3)) }); setScaleText(dec(scale, 3)) }}>Con un número</button>
      </div>
      {dp.mode === 'anchor' ? <>
        <button type="button" className="card tap row gap-12" style={{ padding: 14, marginTop: 10, textAlign: 'left' }} onClick={openAnchor}>
          <span className="grow t-body">{cap(qtyText(items, cleanAnchor(dp)))} <span className="mute">debería dar</span></span>
          <b className="num t-md">{dp.anchor_points} pts</b><Chev />
        </button>
        <p className="ios-foot">Equivale a {perStandard(scale, pack)}. Si el pack se recalibra, este ejemplo sigue dando {dp.anchor_points}.</p>
      </> : <>
        <div className="ios-group" style={{ marginTop: 10 }}>
          <label className="ios-row">
            <span className="grow">Puntos por {std ? plural(std.name, 1) : 'unidad'}</span>
            <input className="input num" inputMode="decimal" style={{ width: 110, textAlign: 'right' }} value={scaleText}
              onChange={(e) => { setScaleText(e.target.value); const n = Number(e.target.value.replace(',', '.')); if (Number.isFinite(n) && n >= 0) patch({ scale: Math.min(1000, n) }) }} />
          </label>
        </div>
        <p className="ios-foot">Los puntos de cada ítem salen de multiplicar esto por su peso. Si el pack se recalibra, los puntos cambian.</p>
      </>}

      <p className="ios-cap">Ítems que se cuentan en esta tarea</p>
      <div className="ios-group">
        {pack.items.filter((it) => !it.archived).map((it) => {
          const on = !dp.excluded_items.includes(it.id)
          const own = dp.item_weights[it.id]
          return (
            <div key={it.id} className="ios-row">
              <Switch on={on} label={`Contar ${it.name}`} onChange={(v) => patch({ excluded_items: v ? dp.excluded_items.filter((x) => x !== it.id) : [...dp.excluded_items, it.id] })} />
              <span className="grow" style={{ opacity: on ? 1 : .5 }}>{it.name}</span>
              <button type="button" className="stack" style={{ alignItems: 'flex-end', minHeight: 44, justifyContent: 'center' }} disabled={!on}
                onClick={() => { haptic(); setWItem(it.id); setWText(dec(own ?? it.weight, 3)); weightSheet.show() }}>
                <span className="num t-sm">{dec(own ?? it.weight)}x</span>
                <span className="t-cap" style={{ color: own != null ? 'var(--sec-d)' : undefined }}>{own != null ? 'ajustado en esta tarea' : 'del pack'}</span>
              </button>
            </div>
          )
        })}
      </div>
      <p className="ios-foot">Toca un peso para ajustarlo solo aquí. Los demás valores vienen del pack {pack.name} y se cambian allá.</p>
      {sharing.map((t) => {
        const otp = t.task_packs!.find((x) => x.pack_id === pack.id)!
        return <p key={t.id} className="ios-foot"><b>{t.name}</b> usa el mismo pack con {perStandard(scaleOf(otp, pack), pack)}.</p>
      })}
      <button type="button" className="btn danger plain block" style={{ marginTop: 20 }} onClick={() => { haptic(); onRemove() }}>Quitar el pack de esta tarea</button>

      <Sheet open={weightSheet.open && !!editing} onClose={weightSheet.hide} label="Peso en esta tarea">
        {editing && (
          <div className="stack gap-12">
            <h2 className="t-lg">Peso de {editing.name.toLowerCase()} en esta tarea</h2>
            <label className="row gap-12">
              <span className="t-body grow">1 {plural(editing.name, 1)} cuesta lo mismo que</span>
              <input className="input num" inputMode="decimal" style={{ width: 96, textAlign: 'center' }} value={wText} onChange={(e) => setWText(e.target.value)} />
              <span className="t-body">{std ? plural(std.name, 2) : ''}</span>
            </label>
            <p className="t-cap">En el pack vale {dec(editing.weight)}x.</p>
            <button type="button" className="btn block" onClick={() => {
              const n = Number(wText.replace(',', '.'))
              if (!(n > 0 && n <= 1000)) return
              const w = { ...dp.item_weights }
              if (Math.abs(n - editing.weight) < 1e-9) delete w[editing.id]; else w[editing.id] = n
              patch({ item_weights: w }); weightSheet.hide()
            }}>Listo</button>
            {dp.item_weights[editing.id] != null && (
              <button type="button" className="btn ghost plain block" onClick={() => {
                const w = { ...dp.item_weights }; delete w[editing.id]; patch({ item_weights: w }); weightSheet.hide()
              }}>Usar el del pack ({dec(editing.weight)}x)</button>
            )}
          </div>
        )}
      </Sheet>
    </div>
  )
}

/** Ejemplo que fija la escala: un registro típico y cuántos puntos debería dar. */
function AnchorEditor({ dp, pack, taskName, patch, similar }: {
  dp: DPack; pack: Pack; taskName: string; patch: (ch: Partial<DPack>) => void; similar: (n: number) => Task[]
}) {
  const tp = asTaskPack(dp, '', 0)
  const items = taskItems(tp, pack)
  const std = standardOf(pack)
  const stdName = std ? plural(std.name, 2) : 'unidades'
  const anchor = cleanAnchor(dp)
  const e = effort(items, anchor)
  const scale = e > 0 ? Math.min(1000, dp.anchor_points / e) : 0
  const pts = (q: Quantities) => Math.max(1, pgRound(scale * effort(items, q)))
  const half = Object.fromEntries(Object.entries(anchor).map(([k, v]) => [k, Math.max(1, Math.round(v / 2))]))
  const double = Object.fromEntries(items.map((it) => [it.id, Math.min(it.max_qty, (anchor[it.id] ?? 0) * 2)]))
  const maxed = Object.fromEntries(items.map((it) => [it.id, it.max_qty]))
  const sim = similar(dp.anchor_points)
  return (
    <div className="stack gap-6">
      <p className="t-body mute">Piensa en una vez normal de {taskName.trim() ? <b>«{taskName.trim()}»</b> : 'esta tarea'}. ¿Cuánto se hizo?</p>
      <div className="card" style={{ padding: 0, marginTop: 8 }}>
        {items.map((it) => {
          const n = dp.anchor[it.id] ?? 0
          const eq = it.weight * Math.pow(n, it.curve)
          return (
            <div key={it.id} className="qty-row">
              <span className="stack grow" style={{ gap: 2 }}><span className="t-md">{cap(plural(it.name, 2))}</span>
                {n > 0 && <span className="t-cap">{it.standard ? `${n} ${plural(it.name, n)}` : `≈ ${dec(eq, 1)} ${stdName}`}</span>}</span>
              <Counter value={n} max={it.max_qty} label={it.name} onChange={(v) => patch({ anchor: { ...dp.anchor, [it.id]: v } })} />
            </div>
          )
        })}
      </div>
      <p className="ios-foot">Esfuerzo total: {dec(e, 1)} {stdName} equivalentes.</p>
      <p className="ios-cap">¿Cuántos puntos debería dar?</p>
      <div className="row gap-12" style={{ flexWrap: 'wrap' }}>
        <Counter value={dp.anchor_points} max={1000} label="Puntos del ejemplo" onChange={(v) => patch({ anchor_points: Math.max(1, v) })} />
        {sim.length > 0 && <span className="t-cap grow">Parecidas: {sim.map((t, i) => <span key={t.id}>{i ? ' · ' : ''}{t.name} <b className="num">{t.points}</b></span>)}</span>}
      </div>
      {e > 0 && <>
        <p className="ios-cap">Con esta escala</p>
        <div className="ios-group">
          {[half, double, maxed].map((q, i) => (
            <div key={i} className="ios-row"><span className="grow t-body">{i === 2 ? 'Todo al máximo' : cap(qtyText(items, q))}</span><b className="num">{pts(q)} pts</b></div>
          ))}
        </div>
      </>}
      {e <= 0 && <p className="ios-foot" style={{ color: 'var(--red)' }}>Indica al menos una cantidad en el ejemplo.</p>}
    </div>
  )
}
