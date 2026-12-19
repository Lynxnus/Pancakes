import { useCallback, useMemo, useRef, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { loadSnapshot, useHousehold, useMe, useMyStats, usePacks, useProfiles, useRegister, useRegisterApproved, useStreaks, useTasks, useToday, useZones } from '../lib/data'
import { clampQty, dec, effort, predictPoints, signed, taskItems, type Quantities } from '../lib/points'
import { haptic, useEnterClass, useGo, useKeyboardInset } from '../lib/native'
import { useSession } from '../lib/session'
import { errMsg, supabase } from '../lib/supabase'
import type { Log, Pack, Task } from '../lib/types'
import { QtyRow } from '../components/Qty'
import { EmojiField } from '../components/EmojiPicker'
import { toEmoji } from '../lib/emoji'
import { TopBar } from '../components/TopBar'
import { Icon, TaskTile } from '../components/Icon'
import { Splash } from './Start'
import { MeButton } from '../components/ProfileSheets'
import { Avatar } from '../components/Avatar'
import { PinPad } from '../components/PinPad'
import { Sheet, useSheet } from '../components/Sheet'

// Registro en curso: la promesa sobrevive al cambio de pantalla y la celebración la espera.
export const inflight = new Map<string, Promise<Log>>()

// Respuestas en curso por tarea: sobreviven al ir y volver de la pantalla de aprobación.
interface Draft { answers: Record<string, string | boolean>; note: string; quantities: Quantities }
const drafts = new Map<string, Draft>()

/** Tarea compleja: su puntaje depende de cantidades (usa packs). */
const byQty = (t: Task) => (t.task_packs ?? []).length > 0

/** Tareas ordenadas por cuántas veces las registró esta persona (últimos 90 días). */
function useSortedTasks() {
  const { data: tasks } = useTasks()
  const { data: stats } = useMyStats()
  return useMemo(() => {
    if (!tasks) return undefined
    const c = stats?.counts ?? {}
    return [...tasks].sort((a, b) => (c[b.id] ?? 0) - (c[a.id] ?? 0) || a.sort_order - b.sort_order)
  }, [tasks, stats])
}

export function Register() {
  const tasks = useSortedTasks()
  const { data: house } = useHousehold()
  const me = useMe()
  const { today } = useToday()
  const go = useGo()
  const enter = useEnterClass('registrar')
  const { data: packs } = usePacks()
  const quick = useSheet('tarea-rapida')
  const listRef = useRef<HTMLDivElement>(null)
  const isAdmin = me?.role === 'admin'

  if (!tasks) return <Splash />
  const featured = house?.featured_on === today ? tasks.find((t) => t.id === house.featured_task_id) : undefined
  const top = tasks.length >= 4 ? tasks.slice(0, 4) : []
  const rest = tasks.length >= 4 ? tasks.slice(4) : tasks
  const open = (t: Task) => { haptic(); go(`/registrar/${t.id}`) }

  return (
    <main className={`screen ui ${enter}`} style={{ paddingBottom: 'calc(var(--sab) + 32px)' }}>
      <TopBar title="¿Qué hiciste?" right={<MeButton size={42} />} />
      {isAdmin && (
        <div className="grid2" style={{ marginTop: 16 }}>
          <button type="button" className="btn blue plain" style={{ whiteSpace: 'nowrap' }} onClick={() => { haptic(); quick.show() }}>
            <Icon name="plus" size={20} stroke={3} /> Nueva tarea
          </button>
          <button type="button" className="btn white plain" onClick={() => { haptic(); listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>
            Registrar
          </button>
        </div>
      )}
      {featured && (
        <div className="card gold row gap-12 rise-in" style={{ padding: '10px 14px', marginTop: 16 }}>
          <Icon name="star" size={28} color="var(--acc-ink)" fill="var(--acc)" stroke={2.2} />
          <div className="grow">
            <div className="t-sm">Tarea destacada de hoy</div>
            <div className="t-cap" style={{ color: 'var(--acc-ink)' }}>{featured.name} vale x{Number(house!.featured_multiplier)}</div>
          </div>
        </div>
      )}
      <div ref={listRef} style={{ scrollMarginTop: 'calc(var(--sat) + 12px)' }} />
      {top.length > 0 && <>
        <h2 className="t-label" style={{ padding: '18px 0 10px' }}>Tus favoritas</h2>
        <div className="grid2">
          {top.map((t, i) => {
            const p = predictPoints(t, me, house, today, undefined, undefined, packs)
            return (
              <button key={t.id} type="button" className="card tap stack gap-10 rise-in" style={{ padding: 14, ['--i' as string]: i }} onClick={() => open(t)}>
                <TaskTile icon={t.icon} seed={t.id} />
                <span className="t-sm" style={{ minHeight: 42 }}>{t.name}</span>
                <span className={`pill${p.featured ? ' green' : ''} num`} style={{ alignSelf: 'flex-start' }}>{byQty(t) ? 'según cantidad' : `+${p.points} pts`}</span>
              </button>
            )
          })}
        </div>
      </>}
      {rest.length > 0 && <>
        <h2 className="t-label" style={{ padding: '18px 0 10px' }}>{top.length ? 'Todas las tareas' : 'Tareas'}</h2>
        <div className="stack gap-10">
          {rest.map((t, i) => {
            const p = predictPoints(t, me, house, today, undefined, undefined, packs)
            return (
              <button key={t.id} type="button" className="card tap row gap-12 rise-in" style={{ padding: '8px 14px', ['--i' as string]: i + 4 }} onClick={() => open(t)}>
                <TaskTile icon={t.icon} seed={t.id} size={44} radius={14} />
                <span className="t-sm grow">{t.name}</span>
                <span className={`pill${p.featured ? ' green' : ''} num`} style={{ fontSize: byQty(t) ? 14 : 16 }}>{byQty(t) ? 'según cantidad' : `+${p.points}`}</span>
              </button>
            )
          })}
        </div>
      </>}
      {tasks.length === 0 && <p className="t-body mute" style={{ paddingTop: 24 }}>
        {isAdmin ? 'Todavía no hay tareas. Crea la primera con "Nueva tarea".' : 'Todavía no hay tareas. Quien administra la casa puede crearlas.'}</p>}
      {isAdmin && <QuickTask open={quick.open} onClose={quick.hide} />}
    </main>
  )
}

export function TaskDetail() {
  useKeyboardInset()
  const { id } = useParams()
  const { data: tasks } = useTasks()
  const { data: zones } = useZones()
  const { data: stats } = useMyStats()
  const { data: house } = useHousehold()
  const { data: streaks } = useStreaks()
  const me = useMe()
  const { today } = useToday()
  const register = useRegister()
  const go = useGo()
  const { data: packs } = usePacks()
  const task = tasks?.find((t) => t.id === id)

  // Última respuesta de esta persona en cada campo = valor por defecto
  const defaults = useMemo(() => {
    const d: Record<string, string | boolean> = {}
    if (!task || !stats) return d
    for (const f of task.task_fields) {
      if (f.kind === 'note' || !(f.id in stats.last_answers)) continue
      const v = stats.last_answers[f.id]
      // Una opción que ya no existe no sirve como respuesta por defecto
      if (f.kind === 'choice' && !f.options?.some((o) => o.id === v)) continue
      d[f.id] = v
    }
    return d
  }, [task, stats])

  const [answers, setAnswers] = useState<Record<string, string | boolean> | null>(() => id ? drafts.get(id)?.answers ?? null : null)
  const [note, setNote] = useState(() => id ? drafts.get(id)?.note ?? '' : '')
  const [qty, setQty] = useState<Quantities>(() => id ? drafts.get(id)?.quantities ?? {} : {})
  const values = answers ?? defaults

  if (tasks && !task) return <Navigate to="/registrar" replace />
  if (!task) return <Splash />

  const fields = task.task_fields
  const missing = fields.some((f) => f.kind !== 'note' && values[f.id] === undefined)
  const p = predictPoints(task, me, house, today, values, qty, packs)
  const set = (fid: string, v: string | boolean) => { haptic(); setAnswers({ ...values, [fid]: v }) }
  const groups = qtyGroups(task, packs, qty)
  const empty = p.breakdown.empty
  // Solo se envían cantidades mayores que 0 de ítems que la tarea cuenta
  const sentQty = cleanQty(groups, qty)

  const needsApproval = !!house?.approval_required

  const submit = () => {
    if (missing || empty) return
    haptic()
    if (needsApproval) {
      drafts.set(task.id, { answers: values, note, quantities: sentQty })
      go(`/registrar/${task.id}/aprobar`)
      return
    }
    const key = crypto.randomUUID()
    const zoneField = fields.find((f) => f.kind === 'zone')
    const promise = register.mutateAsync({
      taskId: task.id, answers: values, quantities: sentQty, note: note.trim() || null,
      preview: { points: p.points, taskName: task.name, taskIcon: task.icon, featured: p.featured, today,
        zoneId: zoneField ? (values[zoneField.id] as string) ?? null : null },
    })
    promise.catch(() => {})
    inflight.set(key, promise)
    const s = streaks?.find((x) => x.profile_id === me?.id)
    go('/celebrar', {
      replace: true, kind: 'fade',
      state: { key, taskName: task.name, points: p.points, featured: p.featured,
        prevStreak: s?.current ?? 0, lastDay: s?.last_day ?? null,
        days: stats?.days ?? [] },
    })
  }

  return (
    <main className="screen with-cta ui">
      <TopBar progress={fields.length ? 0.5 : 0.9} fallback="/registrar" right={<MeButton size={42} />} />
      <div className="row gap-16" style={{ paddingTop: 20 }}>
        <TaskTile icon={task.icon} seed={task.id} size={84} radius={26} />
        <div className="stack gap-8">
          <h1 className="t-lg" style={{ fontSize: 30 }}>{task.name}</h1>
          <span className="pill green num" style={{ alignSelf: 'flex-start', fontSize: 18, padding: '4px 14px' }}>
            {empty ? 'Según cantidad' : `+${p.points} puntos`}{p.featured ? ` · x${Number(house!.featured_multiplier)}` : ''}
          </span>
        </div>
      </div>

      {groups.map((g) => (
        <section key={g.pack.id} style={{ paddingTop: 24 }}>
          <div className="row gap-8" style={{ marginBottom: 10 }}>
            <h2 className="t-md grow"><span className="emoji">{g.pack.icon}</span> {g.pack.name}</h2>
            {g.points > 0 && <span className="t-cap num">≈ {dec(g.points, 1)} pts</span>}
          </div>
          <div className="card" style={{ padding: 0 }}>
            {g.items.map((it) => (
              <QtyRow key={it.id} name={it.name} label={it.label} max={it.max_qty} control={it.control}
                value={clampQty(qty[it.id], it)} onChange={(v) => setQty((o) => ({ ...o, [it.id]: v }))} />
            ))}
          </div>
        </section>
      ))}

      {fields.map((f) => (
        <section key={f.id} style={{ paddingTop: 24 }}>
          {f.kind === 'note'
            ? <label className="stack gap-10">
                <span className="t-md">{f.label} <span className="t-cap">(opcional)</span></span>
                <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={280}
                  placeholder="Algo que quieras contar" enterKeyHint="done" autoComplete="off"
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
              </label>
            : <>
                <h2 className="t-md" style={{ marginBottom: 12 }}>{f.label}</h2>
                {f.kind === 'zone'
                  ? <div className="chips" role="group" aria-label={f.label}>
                      {zones?.map((z) => (
                        <button key={z.id} type="button" className="chip" aria-pressed={values[f.id] === z.id} onClick={() => set(f.id, z.id)}>
                          {values[f.id] === z.id && <Icon name="check" size={20} stroke={3.2} />}{z.name}
                        </button>
                      ))}
                    </div>
                  : f.kind === 'choice'
                  ? <div className="chips" role="group" aria-label={f.label}>
                      {(f.options ?? []).map((o) => (
                        <button key={o.id} type="button" className="chip" aria-pressed={values[f.id] === o.id} onClick={() => set(f.id, o.id)}>
                          {values[f.id] === o.id && <Icon name="check" size={20} stroke={3.2} />}{o.label}
                          {o.points !== 0 && <span className="num" style={{ opacity: .75, fontSize: 15 }}>{signed(o.points)}</span>}
                        </button>
                      ))}
                    </div>
                  : <div className="grid2" role="group" aria-label={f.label}>
                      {[true, false].map((v) => (
                        <button key={String(v)} type="button" className="chip" aria-pressed={values[f.id] === v}
                          style={{ justifyContent: 'center', fontSize: 20 }} onClick={() => set(f.id, v)}>
                          {values[f.id] === v && <Icon name="check" size={20} stroke={3.2} />}{v ? 'Sí' : 'No'}
                          {v && !!f.yes_points && <span className="num" style={{ opacity: .75, fontSize: 15 }}>{signed(f.yes_points)}</span>}
                        </button>
                      ))}
                    </div>}
              </>}
        </section>
      ))}

      <div className="cta-dock">
        <button type="button" className="btn block lg num" disabled={missing || empty} onClick={submit}>
          {missing ? 'Responde para seguir' : empty ? 'Indica al menos una cantidad' : needsApproval ? 'Solicitar aprobación' : `Registrar +${p.points}`}
        </button>
      </div>
    </main>
  )
}

// ---------------------------------------------------------------------
// Aprobación (v1.6): resumen de lo marcado y PIN de otra persona.
// No hay "rechazar": solo aprobar o volver.
// ---------------------------------------------------------------------

export function Approve() {
  const { id } = useParams()
  const { data: tasks } = useTasks()
  const { data: zones } = useZones()
  const { data: house } = useHousehold()
  const { data: stats } = useMyStats()
  const { data: streaks } = useStreaks()
  const { data: profiles } = useProfiles()
  const me = useMe()
  const { today } = useToday()
  const approve = useRegisterApproved()
  const go = useGo()
  const { data: packs } = usePacks()
  const pinSheet = useSheet('aprobar')
  const task = tasks?.find((t) => t.id === id)
  const draft = id ? drafts.get(id) : undefined

  if (tasks && (!task || !draft)) return <Navigate to={task ? `/registrar/${task.id}` : '/registrar'} replace />
  if (!task || !draft) return <Splash />
  // Si el admin la desactivó mientras tanto, se vuelve al registro normal
  if (house && !house.approval_required) return <Navigate to={`/registrar/${task.id}`} replace />

  const p = predictPoints(task, me, house, today, draft.answers, draft.quantities, packs)
  const qtyRows = qtyGroups(task, packs).flatMap((g) => g.items).filter((it) => (draft.quantities[it.id] ?? 0) > 0)
  const approvers = profiles?.filter((x) => x.id !== me?.id && x.has_pin).length ?? 0

  const answerText = (fid: string, kind: string) => {
    const v = draft.answers[fid]
    if (kind === 'zone') return zones?.find((z) => z.id === v)?.name ?? '–'
    if (kind === 'yesno') return v === true ? 'Sí' : v === false ? 'No' : '–'
    const f = task.task_fields.find((x) => x.id === fid)
    return f?.options?.find((o) => o.id === v)?.label ?? '–'
  }

  const check = async (pin: string) => {
    const r = await approve.mutateAsync({ taskId: task.id, answers: draft.answers, quantities: draft.quantities, note: draft.note.trim() || null, pin })
    if (r.status !== 'ok') return r.status
    drafts.delete(task.id)
    const key = crypto.randomUUID()
    inflight.set(key, Promise.resolve(r.log))
    const s = streaks?.find((x) => x.profile_id === me?.id)
    pinSheet.hide()
    setTimeout(() => go('/celebrar', {
      replace: true, kind: 'fade',
      state: { key, taskName: task.name, points: r.log.points, featured: r.log.featured,
        prevStreak: s?.current ?? 0, lastDay: s?.last_day ?? null, days: stats?.days ?? [] },
    }), 0)
    return 'ok' as const
  }

  return (
    <main className="screen with-cta ui">
      <TopBar title="Aprobación" fallback={`/registrar/${task.id}`} />
      <p className="t-body mute" style={{ paddingTop: 8 }}>Muéstrale esto a otra persona de la casa. Para aprobar, escribe su PIN.</p>

      <div className="card stack" style={{ marginTop: 16, padding: 16, gap: 14 }}>
        <div className="row gap-12">
          {me && <Avatar name={me.name} color={me.color} size={44} />}
          <div className="stack grow" style={{ gap: 2 }}>
            <span className="t-cap">Lo marcó</span>
            <span className="t-md">{me?.name}</span>
          </div>
        </div>
        <div className="row gap-12">
          <TaskTile icon={task.icon} seed={task.id} size={56} radius={18} />
          <div className="stack gap-6 grow">
            <span className="t-md">{task.name}</span>
            <span className="pill green num" style={{ alignSelf: 'flex-start' }}>+{p.points} puntos{p.featured ? ` · x${Number(house!.featured_multiplier)}` : ''}</span>
          </div>
        </div>
        {task.task_fields.filter((f) => f.kind !== 'note').map((f) => (
          <div key={f.id} className="row gap-12" style={{ borderTop: '2px solid var(--line-soft)', paddingTop: 10 }}>
            <span className="t-body mute grow">{f.label}</span>
            <span className="t-md" style={{ textAlign: 'right' }}>{answerText(f.id, f.kind)}</span>
          </div>
        ))}
        {qtyRows.map((it) => (
          <div key={it.id} className="row gap-12" style={{ borderTop: '2px solid var(--line-soft)', paddingTop: 10 }}>
            <span className="t-body mute grow">{it.name}</span>
            <span className="t-md num">{draft.quantities[it.id]}</span>
          </div>
        ))}
        {draft.note.trim() && (
          <div className="stack" style={{ gap: 4, borderTop: '2px solid var(--line-soft)', paddingTop: 10 }}>
            <span className="t-body mute">Nota</span>
            <span className="t-body selectable">{draft.note.trim()}</span>
          </div>
        )}
      </div>

      {profiles && approvers === 0 && (
        <p className="t-body" role="alert" style={{ color: 'var(--red)', marginTop: 16 }}>
          Nadie más tiene PIN, así que nadie puede aprobar. Pide a quien administra que ponga PIN a otro perfil o desactive la aprobación.
        </p>
      )}

      <div className="cta-dock">
        <button type="button" className="btn block lg" disabled={approvers === 0 && !!profiles} onClick={() => { haptic(); pinSheet.show() }}>Aprobar</button>
      </div>

      <Sheet open={pinSheet.open} onClose={pinSheet.hide} label="PIN para aprobar">
        <div className="stack gap-12">
          <h2 className="t-lg">PIN de quien aprueba</h2>
          <p className="t-body mute">Tiene que ser de otra persona, no el tuyo.</p>
          {pinSheet.open && <PinPad compact check={check} onOk={() => {}} wrongText="Ese PIN no sirve para aprobar" />}
        </div>
      </Sheet>
    </main>
  )
}

// ---------------------------------------------------------------------
// Cantidades (v1.9): ítems de cada pack que cuenta la tarea.
// ---------------------------------------------------------------------

type Group = { pack: Pack; items: ReturnType<typeof taskItems>; points: number }

/** Grupos por pack con los puntos (antes de multiplicadores) que aporta cada uno según `q`. */
function qtyGroups(task: Task, packs: Pack[] | undefined, q: Quantities = {}): Group[] {
  const out: Group[] = []
  for (const tp of task.task_packs ?? []) {
    const pack = packs?.find((p) => p.id === tp.pack_id)
    const items = taskItems(tp, pack)
    if (!pack || !items.length) continue
    out.push({ pack, items, points: Number(tp.scale) * effort(items, q) })
  }
  return out
}

function cleanQty(groups: Group[], q: Quantities): Quantities {
  const out: Quantities = {}
  for (const g of groups) for (const it of g.items) {
    const n = clampQty(q[it.id], it)
    if (n > 0) out[it.id] = n
  }
  return out
}

// ---------------------------------------------------------------------
// Tarea rápida (solo admin): nombre, emoji sugerido y esfuerzo.
// ---------------------------------------------------------------------

const EFFORTS = [
  { label: 'Rápida', points: 5 },
  { label: 'Normal', points: 10 },
  { label: 'Larga', points: 20 },
  { label: 'Pesada', points: 40 },
]

function QuickTask({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const { profileId, ready } = useSession()
  const go = useGo()
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('🧹')
  const [manual, setManual] = useState(false)
  const [points, setPoints] = useState(10)
  const [busy, setBusy] = useState<'create' | 'register' | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const onIcon = useCallback((e: string, m: boolean) => { setIcon(e); setManual(m) }, [])
  const valid = name.trim().length > 0

  const reset = () => { setName(''); setIcon('🧹'); setManual(false); setPoints(10); setErr(null) }
  const save = async (then: 'create' | 'register') => {
    if (!valid || busy) return
    haptic(); setBusy(then); setErr(null)
    try {
      await ready()
      const { data, error } = await supabase.rpc('save_task', { p_task: null, p_name: name.trim(), p_icon: icon, p_points: points, p_fields: [] })
      if (error) throw error
      await loadSnapshot(qc, profileId).catch(() => qc.invalidateQueries({ queryKey: ['tasks'] }))
      qc.invalidateQueries({ queryKey: ['admin'] })
      reset(); onClose()
      if (then === 'register') setTimeout(() => go(`/registrar/${data as string}`), 0)
    } catch (e) { setErr(errMsg(e)) } finally { setBusy(null) }
  }

  return (
    <Sheet open={open} onClose={onClose} label="Nueva tarea">
      <div className="stack gap-16">
        <h2 className="t-lg">Nueva tarea</h2>
        <label className="stack gap-8">
          <span className="t-label">Nombre</span>
          <input className="input" value={name} maxLength={40} placeholder="Ej.: Lavar los platos" autoComplete="off"
            enterKeyHint="done" onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
        </label>
        <EmojiField name={name} value={icon} manual={manual} onChange={onIcon} size={64} />
        <div className="stack gap-8">
          <span className="t-label">Esfuerzo</span>
          <div className="grid2" role="group" aria-label="Esfuerzo">
            {EFFORTS.map((e) => (
              <button key={e.points} type="button" className="chip" aria-pressed={points === e.points}
                style={{ justifyContent: 'space-between' }} onClick={() => { haptic(); setPoints(e.points) }}>
                <span>{e.label}</span><span className="num">{e.points} pts</span>
              </button>
            ))}
          </div>
          <p className="t-cap">Se crea simple, sin preguntas. Puedes completarla después en Administración.</p>
        </div>
        {err && <p className="t-body" role="alert" style={{ color: 'var(--red)' }}>{err}</p>}
        <button type="button" className="btn block" disabled={!valid || !!busy} onClick={() => save('register')}>
          {busy === 'register' ? 'Creando…' : <><span className="emoji">{toEmoji(icon)}</span> Crear y registrar</>}
        </button>
        <button type="button" className="btn white block" disabled={!valid || !!busy} onClick={() => save('create')}>
          {busy === 'create' ? 'Creando…' : 'Solo crear'}
        </button>
      </div>
    </Sheet>
  )
}
