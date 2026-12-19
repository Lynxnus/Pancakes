import { useCallback, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAdmin, useAdminList, usePacks } from '../../lib/data'
import { haptic, useBack, useGo, useKeyboardInset, withTransition } from '../../lib/native'
import { errMsg, supabase } from '../../lib/supabase'
import type { Pack, PackItem, Task, TaskPack } from '../../lib/types'
import { dec, effort, pgRound, taskItems, type Quantities } from '../../lib/points'
import { CURVES, curveName, curvePath, defaultLabel, examplesFor, plural, qtyText, scaleOf } from '../../lib/packs'
import { answer, fit, makeProbes, nextPair, progress, type Answer, type CalItem, type Pair, type Probe } from '../../lib/calibrate'
import { Icon } from '../../components/Icon'
import { Archived, ConfirmSheet, ErrorText, MoveButtons, Stepper, move } from '../../components/Kit'
import { Sheet, useSheet } from '../../components/Sheet'
import { EmojiField } from '../../components/EmojiPicker'
import { AdminScreen } from './common'
import { stashPendingPack } from './Editor'
import { Splash } from '../Start'

// =====================================================================
// Packs de cantidades (v1.9): listas de ítems que se cuentan al registrar.
// Pesos y curvas son del pack; cada tarea fija su escala.
// =====================================================================

const Chev = () => <span className="chev"><Icon name="next" size={16} /></span>
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function usesOf(pack: Pack, tasks: Task[] | undefined) {
  return (tasks ?? []).filter((t) => !t.archived && (t.task_packs ?? []).some((tp) => tp.pack_id === pack.id))
}

export function AdminPacks() {
  const { data: packs } = usePacks()
  const { data: tasks } = useAdminList<Task>('tasks')
  const admin = useAdmin()
  const go = useGo()
  const active = packs?.filter((p) => !p.archived) ?? []
  const archived = packs?.filter((p) => p.archived) ?? []
  return (
    <AdminScreen title="Packs"
      right={<button type="button" className="btn sm" style={{ width: 'auto', padding: '0 16px' }} onClick={() => { haptic(); go('/admin/packs/nuevo') }}>Nuevo</button>}>
      <p className="t-body mute">Un pack es una lista de cosas que se cuentan al registrar. Varias tareas pueden usar el mismo.</p>
      {!packs && <div className="card skeleton" style={{ height: 160, border: 0, boxShadow: 'none', marginTop: 16 }} />}
      <div className="stack gap-10" style={{ marginTop: 16 }}>
        {active.map((p) => {
          const used = usesOf(p, tasks)
          return (
            <button key={p.id} type="button" className="card tap row gap-12" style={{ padding: 14, textAlign: 'left' }} onClick={() => { haptic(); go(`/admin/packs/${p.id}`) }}>
              <span className="emoji emoji-box" style={{ width: 52, height: 52, fontSize: 30, borderRadius: 14 }}>{p.icon}</span>
              <span className="stack grow" style={{ gap: 2, minWidth: 0 }}>
                <span className="t-md">{p.name}</span>
                <span className="t-cap">{p.items.filter((i) => !i.archived).map((i) => i.name).join(', ')}</span>
                <span className="t-cap">{used.length ? used.map((t) => t.name).join(' · ') : 'Sin tareas todavía'}</span>
              </span>
              <Chev />
            </button>
          )
        })}
        {packs && !active.length && <p className="t-cap">Todavía no hay packs. Crea uno para tareas como lavar la loza o doblar ropa.</p>}
      </div>
      <Archived count={archived.length}>
        {archived.map((p) => (
          <div key={p.id} className="card list-row" style={{ opacity: .85 }}>
            <span className="emoji" style={{ fontSize: 26 }}>{p.icon}</span>
            <span className="t-sm grow">{p.name}</span>
            <button type="button" className="btn ghost sm plain" disabled={admin.isPending}
              onClick={() => { haptic(); admin.mutate(() => supabase.rpc('save_pack', { p_pack: p.id, p_name: p.name, p_icon: p.icon, p_items: [], p_archived: false })) }}>Restaurar</button>
          </div>
        ))}
      </Archived>
    </AdminScreen>
  )
}

// ---------------------------------------------------------------------
// Editor de pack
// ---------------------------------------------------------------------

interface DItem {
  key: string; id: string | null; name: string; label: string; standard: boolean
  weight: number; curve: number; max_qty: number; control: 'stepper' | 'slider'; calibrated: boolean; archived: boolean
}
interface DPackDraft { name: string; icon: string; iconManual: boolean; items: DItem[] }

const fromPack = (p?: Pack): DPackDraft => ({
  name: p?.name ?? '', icon: p?.icon ?? '📦', iconManual: !!p,
  items: p ? p.items.map((it) => ({ ...it, key: it.id, weight: Number(it.weight), curve: Number(it.curve) }))
    : [{ key: crypto.randomUUID(), id: null, name: '', label: '', standard: true, weight: 1, curve: 1, max_qty: 20, control: 'stepper', calibrated: false, archived: false }],
})

/** El borrador como pack, para calcular con las mismas fórmulas. */
const asPack = (d: DPackDraft, id: string): Pack => ({
  id, name: d.name, icon: d.icon, sort_order: 0, archived: false,
  items: d.items.map((it, i) => ({ ...it, id: it.id ?? it.key, pack_id: id, sort_order: i })) as PackItem[],
})

export function AdminPackEditor() {
  const { id } = useParams()
  const { data: packs } = usePacks()
  if (id === 'nuevo') return <PackForm key="nuevo" />
  if (!packs) return <Splash />
  const pack = packs.find((p) => p.id === id)
  if (!pack) return <Navigate to="/admin/packs" replace />
  return <PackForm key={pack.id} pack={pack} />
}

/** Subpantalla del editor de pack (?vista=item:clave). */
function useItemView() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const open = useCallback((key: string) => {
    haptic()
    const p = new URLSearchParams(location.search); p.set('vista', `item:${key}`)
    withTransition('push', () => { navigate({ pathname: location.pathname, search: p.toString() }, { state: { ...(location.state as object ?? {}), vista: 1 } }); window.scrollTo(0, 0) })
  }, [navigate, location])
  const close = useCallback(() => {
    if ((location.state as { vista?: number } | null)?.vista) withTransition('pop', () => navigate(-1))
    else { const p = new URLSearchParams(location.search); p.delete('vista'); navigate({ pathname: location.pathname, search: p.toString() }, { replace: true }) }
  }, [navigate, location])
  const v = params.get('vista')
  return { key: v?.startsWith('item:') ? v.slice(5) : null, open, close }
}

interface Impact { task: Task; q: Quantities; before: number; after: number }

/** Puntos de la parte del pack (más la base) para un ejemplo, con la escala que tendría la tarea. */
function packPoints(task: Task, tp: TaskPack, pack: Pack, q: Quantities) {
  const scale = scaleOf(tp, pack)
  return Math.max(1, pgRound(task.points + scale * effort(taskItems(tp, pack), q)))
}

export function impactOf(tasks: Task[] | undefined, before: Pack, after: Pack): Impact[] {
  const out: Impact[] = []
  for (const t of usesOf(before, tasks)) {
    const tp = t.task_packs!.find((x) => x.pack_id === before.id)!
    for (const q of examplesFor(tp, before)) {
      out.push({ task: t, q, before: packPoints(t, tp, before, q), after: packPoints(t, tp, after, q) })
    }
  }
  return out
}

function ImpactTable({ rows, pack }: { rows: Impact[]; pack: Pack }) {
  return (
    <div className="ios-group">
      <div className="ios-row" style={{ minHeight: 40 }}>
        <span className="t-label grow">Ejemplo</span><span className="t-label" style={{ width: 64, textAlign: 'center' }}>Antes</span>
        <span className="t-label" style={{ width: 64, textAlign: 'center' }}>Después</span>
      </div>
      {rows.map((r, i) => (
        <div key={i} className="ios-row">
          <span className="stack grow" style={{ gap: 2 }}><span className="t-sm">{r.task.name}</span>
            <span className="t-cap">{cap(qtyText(pack.items, r.q))}{r.task.task_packs?.find((x) => x.pack_id === pack.id)?.anchor === r.q ? ' (ejemplo)' : ''}</span></span>
          <span className="num t-md" style={{ width: 64, textAlign: 'center' }}>{r.before}</span>
          <span className={`num-cell${r.after > r.before ? ' up' : r.after < r.before ? ' down' : ''}`} style={{ width: 64 }}>{r.after}</span>
        </div>
      ))}
    </div>
  )
}

function PackForm({ pack }: { pack?: Pack }) {
  useKeyboardInset()
  const [d, setD] = useState<DPackDraft>(() => fromPack(pack))
  const { data: tasks } = useAdminList<Task>('tasks')
  const admin = useAdmin()
  const back = useBack('/admin/packs')
  const go = useGo()
  const location = useLocation()
  const iv = useItemView()
  const impactSheet = useSheet('impacto')
  const archive = useSheet('archivar-pack')
  const [err, setErr] = useState<string | null>(null)
  const returnTo = (location.state as { returnTo?: string } | null)?.returnTo
  const set = (ch: Partial<DPackDraft>) => setD((o) => ({ ...o, ...ch }))
  const onIcon = useCallback((e: string, m: boolean) => setD((o) => ({ ...o, icon: e, iconManual: m })), [])
  const draftPack = useMemo(() => asPack(d, pack?.id ?? 'nuevo'), [d, pack?.id])
  const impact = useMemo(() => pack ? impactOf(tasks, pack, draftPack) : [], [tasks, pack, draftPack])
  const changed = impact.filter((r) => r.after !== r.before)
  const used = pack ? usesOf(pack, tasks) : []
  const live = d.items.filter((i) => !i.archived)
  const dirty = JSON.stringify(fromPack(pack)) !== JSON.stringify({ ...d, iconManual: !!pack })

  const invalid = !d.name.trim() ? 'Escribe el nombre del pack.'
    : d.items.some((i) => !i.name.trim()) ? 'Cada ítem necesita un nombre.'
    : d.items.some((i) => !(i.weight > 0)) ? 'Cada peso debe ser mayor que 0.' : null

  const doSave = async () => {
    setErr(null)
    try {
      const id = await admin.mutateAsync(() => supabase.rpc('save_pack', {
        p_pack: pack?.id ?? null, p_name: d.name.trim(), p_icon: d.icon, p_archived: false,
        p_items: d.items.map((it) => ({ id: it.id, name: it.name.trim(), label: it.label.trim() || defaultLabel(it.name), weight: it.weight, curve: it.curve,
          max_qty: it.max_qty, control: it.control, calibrated: it.calibrated, archived: it.archived })),
      })) as string
      if (!pack && returnTo) stashPendingPack(returnTo, id)
      impactSheet.open ? (impactSheet.hide(), setTimeout(back, 300)) : back()
    } catch (e) { setErr(errMsg(e)) }
  }
  const save = () => {
    if (invalid) { setErr(invalid); return }
    haptic()
    if (changed.length) impactSheet.show(); else void doSave()
  }

  const item = iv.key ? d.items.find((x) => x.key === iv.key) : undefined
  if (iv.key && !item) return <Navigate to="." replace />
  if (item) {
    const std = d.items.find((x) => x.standard)
    return (
      <AdminScreen title="Ítem" fallback={location.pathname}
        right={<button type="button" className="btn ghost sm plain" onClick={iv.close}>Listo</button>}>
        <ItemEditor it={item} std={std} onChange={(ch) => set({ items: d.items.map((x) => x.key === item.key ? { ...x, ...ch, calibrated: 'weight' in ch || 'curve' in ch ? false : x.calibrated } : x) })} />
      </AdminScreen>
    )
  }

  const calibrated = live.filter((i) => i.calibrated || i.standard).length
  return (
    <AdminScreen title={pack ? `Pack ${pack.name}` : 'Nuevo pack'} fallback="/admin/packs"
      right={<button type="button" className="btn sm" style={{ width: 'auto', padding: '0 16px' }} disabled={admin.isPending} onClick={save}>{admin.isPending ? 'Guardando…' : 'Guardar'}</button>}>
      <label className="stack gap-8">
        <span className="field-label">Nombre</span>
        <input className="input" value={d.name} maxLength={30} placeholder="Loza" autoComplete="off" enterKeyHint="done"
          onChange={(e) => set({ name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
      </label>
      <div style={{ marginTop: 16 }}><EmojiField name={d.name} value={d.icon} manual={d.iconManual} onChange={onIcon} size={64} /></div>

      <p className="ios-cap">Ítems <span style={{ float: 'right' }}>Peso</span></p>
      <div className="ios-group">
        {d.items.map((it, i) => it.archived ? null : (
          <div key={it.key} className="ios-row" style={{ paddingRight: 6 }}>
            <button type="button" className="row gap-8 grow" style={{ minHeight: 48, textAlign: 'left' }} onClick={() => iv.open(it.key)}>
              <span className="stack grow" style={{ gap: 2 }}>
                <span className="row gap-6"><span className="t-sm">{it.name || 'Sin nombre'}</span>{it.standard && <span className="pill" style={{ fontSize: 12 }}>Estándar</span>}</span>
                <span className="t-cap">Máx. {it.max_qty} · {it.control === 'slider' ? 'Slider' : 'Contador'}</span>
              </span>
              <span className="num t-md">{dec(it.weight)}x</span>
            </button>
            {live.length > 1 && <MoveButtons index={i} count={d.items.length} name={it.name} onMove={(to) => set({ items: move(d.items, i, to) })} />}
          </div>
        ))}
        <button type="button" className="ios-row" style={{ color: 'var(--sec-d)', fontWeight: 800 }} onClick={() => {
          const k = crypto.randomUUID()
          set({ items: [...d.items, { key: k, id: null, name: '', label: '', standard: false, weight: 1, curve: 1, max_qty: 20, control: 'stepper', calibrated: false, archived: false }] })
          iv.open(k)
        }}><Icon name="plus" size={20} stroke={3} /> Agregar ítem</button>
      </div>
      <p className="ios-foot">El peso dice cuánto esfuerzo es cada uno comparado con {d.items.find((x) => x.standard)?.name ? `un ${d.items.find((x) => x.standard)!.name.toLowerCase()}` : 'el estándar'}, no cuántos puntos da. Los puntos los fija cada tarea.</p>

      {pack && <>
        <p className="ios-cap">Calibración <span style={{ float: 'right', textTransform: 'none' }}>{calibrated} de {live.length} ítems calibrados</span></p>
        <button type="button" className="btn blue block" disabled={dirty || live.length < 2}
          onClick={() => { haptic(); go(`/admin/packs/${pack.id}/calibrar`) }}>Calibrar comparando</button>
        <p className="ios-foot">{dirty ? 'Guarda los cambios antes de calibrar.' : live.length < 2 ? 'Agrega otro ítem para poder comparar.' : 'Compara parejas de cantidades y Pancakes propone pesos y curvas.'}</p>
        <p className="ios-foot">Usado en: {used.length ? used.map((t) => t.name).join(', ') : 'ninguna tarea'}.</p>
      </>}

      <Archived count={d.items.filter((i) => i.archived).length}>
        {d.items.filter((i) => i.archived).map((it) => (
          <div key={it.key} className="card list-row" style={{ opacity: .85 }}>
            <span className="t-sm grow">{it.name}</span>
            <button type="button" className="btn ghost sm plain" onClick={() => set({ items: d.items.map((x) => x.key === it.key ? { ...x, archived: false } : x) })}>Restaurar</button>
          </div>
        ))}
      </Archived>

      <ErrorText>{err}</ErrorText>
      {pack && <button type="button" className="btn danger plain block" style={{ marginTop: 24 }} onClick={() => { haptic(); archive.show() }}>Archivar pack</button>}

      <Sheet open={impactSheet.open} onClose={impactSheet.hide} label="Cambios del pack">
        <div className="stack gap-12">
          <h2 className="t-lg">Esto cambia los puntos de {new Set(changed.map((r) => r.task.id)).size === 1 ? '1 tarea' : `${new Set(changed.map((r) => r.task.id)).size} tareas`}</h2>
          <p className="t-body mute">Desde ahora. Los registros anteriores conservan sus puntos.</p>
          <ImpactTable rows={impact} pack={draftPack} />
          <ErrorText>{err}</ErrorText>
          <button type="button" className="btn block lg" disabled={admin.isPending} onClick={() => void doSave()}>{admin.isPending ? 'Guardando…' : 'Guardar'}</button>
          <button type="button" className="btn ghost plain block" onClick={impactSheet.hide}>Volver</button>
        </div>
      </Sheet>
      {pack && (
        <ConfirmSheet name="archivar-pack" title={`¿Archivar el pack «${pack.name}»?`} confirm="Archivar" danger
          body={used.length ? `Lo usan ${used.map((t) => t.name).join(', ')}. Esas tareas lo siguen usando hasta que lo quites de cada una; deja de aparecer para agregarlo a tareas nuevas.` : 'Deja de aparecer para agregarlo a tareas. Puedes restaurarlo desde la lista.'}
          onConfirm={async () => {
            await admin.mutateAsync(() => supabase.rpc('save_pack', { p_pack: pack.id, p_name: pack.name, p_icon: pack.icon, p_items: [], p_archived: true }))
            setTimeout(back, 300)
          }} />
      )}
    </AdminScreen>
  )
}

function CurveIcon({ c }: { c: number }) {
  return (
    <svg width={44} height={28} viewBox="-2 -2 48 32" aria-hidden="true">
      <path d="M0 28 H44" stroke="var(--line)" strokeWidth={2} />
      <path d={curvePath(c)} fill="none" stroke="var(--sec-d)" strokeWidth={3} strokeLinecap="round" />
    </svg>
  )
}

function ItemEditor({ it, std, onChange }: { it: DItem; std?: DItem; onChange: (ch: Partial<DItem>) => void }) {
  const [wText, setWText] = useState(dec(it.weight, 3))
  const n = plural(it.name || 'unidad', 10)
  const nearest = CURVES.reduce((a, b) => Math.abs(b.value - it.curve) < Math.abs(a.value - it.curve) ? b : a)
  const custom = Math.abs(nearest.value - it.curve) > 0.02
  return (
    <div className="stack gap-6">
      <label className="stack gap-8">
        <span className="field-label">Nombre</span>
        <input className="input" value={it.name} maxLength={30} placeholder="Olla" autoComplete="off" onChange={(e) => onChange({ name: e.target.value })} />
      </label>
      <label className="stack gap-8" style={{ marginTop: 12 }}>
        <span className="field-label">Pregunta al registrar</span>
        <input className="input" value={it.label} maxLength={60} autoComplete="off" placeholder={defaultLabel(it.name || 'ítem')} onChange={(e) => onChange({ label: e.target.value })} />
      </label>

      <p className="ios-cap">Peso</p>
      {it.standard
        ? <p className="ios-foot" style={{ marginTop: 0 }}>Es el ítem estándar: vale 1x y los demás se miden comparados con él.</p>
        : <div className="ios-group"><label className="ios-row" style={{ flexWrap: 'wrap' }}>
            <span>1 {plural(it.name || 'ítem', 1)} cuesta lo mismo que</span>
            <input className="input num" inputMode="decimal" style={{ width: 90, textAlign: 'center' }} value={wText}
              onChange={(e) => { setWText(e.target.value); const v = Number(e.target.value.replace(',', '.')); if (v > 0 && v <= 1000) onChange({ weight: v }) }} />
            <span>{std ? plural(std.name || 'estándar', 2) : ''}</span>
          </label></div>}

      <p className="ios-cap">¿Cómo crece el esfuerzo?</p>
      <div className="stack gap-8" role="radiogroup" aria-label="Curvatura">
        {CURVES.map((c) => (
          <button key={c.value} type="button" role="radio" className="curve-opt" aria-checked={!custom && nearest.value === c.value} aria-pressed={!custom && nearest.value === c.value}
            onClick={() => { haptic(); onChange({ curve: c.value }) }}>
            <CurveIcon c={c.value} />
            <span className="stack" style={{ gap: 2 }}><span className="t-sm">{c.title}</span><span className="t-cap">{c.ex(n)}</span></span>
          </button>
        ))}
      </div>
      <p className="ios-foot">{custom ? `Calibrado: ${curveName(it.curve).toLowerCase()} (${dec(it.curve)}). ` : ''}Es un punto de partida. La calibración puede afinarlo.</p>

      <p className="ios-cap">Máximo por registro</p>
      <Stepper label="Máximo por registro" value={it.max_qty} min={1} max={1000} onChange={(v) => onChange({ max_qty: v })} />

      <p className="ios-cap">Al registrar se usa</p>
      <div className="seg" role="radiogroup" aria-label="Control">
        <button type="button" role="radio" aria-checked={it.control === 'stepper'} onClick={() => { haptic(); onChange({ control: 'stepper' }) }}>Contador</button>
        <button type="button" role="radio" aria-checked={it.control === 'slider'} onClick={() => { haptic(); onChange({ control: 'slider' }) }}>Slider</button>
      </div>
      <p className="ios-foot">El slider sirve para cantidades grandes (también tiene − y + para afinar).</p>

      {!it.standard && (
        <button type="button" className="btn danger plain block" style={{ marginTop: 20 }} onClick={() => { haptic(); onChange({ archived: !it.archived }) }}>
          {it.archived ? 'Restaurar ítem' : 'Archivar ítem'}</button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------
// Calibración por comparación
// ---------------------------------------------------------------------

export function AdminCalibrate() {
  const { id } = useParams()
  const { data: packs } = usePacks()
  const pack = packs?.find((p) => p.id === id)
  if (!packs) return <Splash />
  if (!pack) return <Navigate to="/admin/packs" replace />
  return <Calibrate key={pack.id} pack={pack} />
}

function Calibrate({ pack }: { pack: Pack }) {
  const items: CalItem[] = useMemo(() => pack.items.filter((i) => !i.archived)
    .map((i) => ({ id: i.id, name: i.name, standard: i.standard, weight: Number(i.weight), curve: Number(i.curve), max_qty: i.max_qty })), [pack])
  const { data: tasks } = useAdminList<Task>('tasks')
  const admin = useAdmin()
  const back = useBack(`/admin/packs/${pack.id}`)
  const [probes, setProbes] = useState<Probe[]>(() => makeProbes(items))
  const [turn, setTurn] = useState(0)
  const [answers, setAnswers] = useState(0)
  const [proposal, setProposal] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const pair = useMemo(() => nextPair(probes, items, turn), [probes, items, turn])
  const result = useMemo(() => fit(probes, items), [probes, items])
  const prog = progress(probes, items)
  const name = (iid: string) => items.find((x) => x.id === iid)?.name ?? ''

  const reply = (p: Pair, a: Answer) => { haptic(); setProbes((ps) => answer(ps, p, a)); setTurn((t) => t + 1); setAnswers((n) => n + 1) }

  // Pack con la propuesta aplicada (solo ítems con respuestas)
  const proposed: Pack = useMemo(() => ({
    ...pack, items: pack.items.map((it) => {
      const r = result.items[it.id]
      if (!r || !r.answers) return it
      return { ...it, weight: it.standard ? 1 : round2(r.weight), curve: round2(r.curve) }
    }),
  }), [pack, result])

  if (proposal) {
    const changes = pack.items.filter((it) => !it.archived).map((it) => ({ it, nw: proposed.items.find((x) => x.id === it.id)! }))
      .filter(({ it, nw }) => Number(it.weight) !== nw.weight || Number(it.curve) !== nw.curve)
    const same = pack.items.filter((it) => !it.archived && !changes.some((c) => c.it.id === it.id)).map((it) => it.name)
    const impact = impactOf(tasks, pack, proposed)
    const apply = async () => {
      setErr(null)
      try {
        await admin.mutateAsync(() => supabase.rpc('save_pack', {
          p_pack: pack.id, p_name: pack.name, p_icon: pack.icon, p_archived: false,
          p_items: proposed.items.map((it) => ({ id: it.id, name: it.name, label: it.label, weight: it.weight, curve: it.curve,
            max_qty: it.max_qty, control: it.control, archived: it.archived,
            calibrated: it.calibrated || prog.find((p) => p.id === it.id)?.state === 'done' })),
        }))
        back()
      } catch (e) { setErr(errMsg(e)) }
    }
    return (
      <AdminScreen title="Propuesta" fallback={`/admin/packs/${pack.id}`}
        cta={<div className="stack gap-8">
          <button type="button" className="btn block lg" disabled={admin.isPending} onClick={() => void apply()}>{admin.isPending ? 'Aplicando…' : 'Aplicar'}</button>
          <button type="button" className="btn ghost plain block" onClick={back}>Descartar</button>
        </div>}>
        <p className="t-body mute">Según tus {answers} {answers === 1 ? 'respuesta' : 'respuestas'}, Pancakes propone:</p>
        <div className="ios-group" style={{ marginTop: 12 }}>
          {changes.map(({ it, nw }) => (
            <div key={it.id} className="ios-row" style={{ alignItems: 'flex-start', paddingTop: 10, paddingBottom: 10 }}>
              <span className="t-md" style={{ width: 90 }}>{it.name}</span>
              <span className="stack grow" style={{ gap: 4 }}>
                {!it.standard && <span className="t-body">Peso {dec(Number(it.weight))} → <b className="num">{dec(nw.weight)}</b></span>}
                <span className="t-body">{curveName(Number(it.curve))} ({dec(Number(it.curve))}) → <b>{Math.abs(Number(it.curve) - nw.curve) < 0.005 ? 'Sin cambio' : `${curveName(nw.curve)} (${dec(nw.curve)})`}</b></span>
              </span>
            </div>
          ))}
          {!changes.length && <div className="ios-row"><span className="t-body">Tus respuestas coinciden con los valores actuales.</span></div>}
        </div>
        {same.length > 0 && changes.length > 0 && <p className="ios-foot">{same.join(' y ')} sin cambios.</p>}
        {result.contradictions.length > 0 && <p className="ios-foot" style={{ color: 'var(--red)' }}>
          Hubo respuestas que se contradicen sobre {result.contradictions.map(name).join(', ').toLowerCase()}: se usó un promedio.</p>}
        {impact.length > 0 && <>
          <p className="ios-cap">Así quedan los puntos <span style={{ float: 'right', textTransform: 'none' }}>Antes → después</span></p>
          <ImpactTable rows={impact} pack={proposed} />
        </>}
        <p className="ios-foot">Nada cambia hasta que apliques. Los registros anteriores no se tocan.</p>
        <ErrorText>{err}</ErrorText>
      </AdminScreen>
    )
  }

  const side = (s: Pair['a'], label: string) => {
    const it = items.find((x) => x.id === s.item)!
    const unit = plural(it.name, s.q)
    return (
      <div className="calib-side">
        <span className="t-label">{label}</span>
        <span className="num" style={{ fontSize: 44, fontWeight: 900, lineHeight: 1 }}>{s.times ? `${s.times} × ${s.q}` : s.q}</span>
        <span className="t-md">{unit}</span>
        <span className="t-cap">{s.times ? `en ${s.times === 2 ? 'dos' : s.times} veces` : pair?.b.times ? 'de una vez' : ''}</span>
        <span className="emoji" aria-hidden="true" style={{ fontSize: 18, lineHeight: 1.2, wordBreak: 'break-all' }}>{pack.icon.repeat(Math.min(s.q * (s.times ?? 1), 12))}</span>
      </div>
    )
  }
  const contra = result.contradictions[0]

  return (
    <AdminScreen title={`Calibrar ${pack.name}`} fallback={`/admin/packs/${pack.id}`}
      right={<button type="button" className="btn ghost sm plain" disabled={!answers} onClick={() => { haptic(); setProposal(true) }}>Terminar</button>}>
      {pair ? <>
        <h2 className="t-lg" style={{ marginTop: 8 }}>¿Cuál cuesta más esfuerzo?</h2>
        <p className="t-body mute">{pair.b.times ? 'Así se mide si hacer muchos de una vez cansa más o menos.' : 'Piensa en el trabajo, no en los puntos.'}</p>
        <div className="grid2" style={{ marginTop: 16 }}>{side(pair.a, 'A')}{side(pair.b, 'B')}</div>
        <div className="grid2" style={{ marginTop: 16 }}>
          <button type="button" className="btn white" onClick={() => reply(pair, 'a')}>A cuesta más</button>
          <button type="button" className="btn white" onClick={() => reply(pair, 'b')}>B cuesta más</button>
        </div>
        <button type="button" className="btn ghost plain block" style={{ marginTop: 8 }} onClick={() => reply(pair, 'eq')}>Cuestan lo mismo</button>
      </> : <div className="card stack gap-8" style={{ padding: 16, marginTop: 16 }}>
        <span className="t-md">Listo: no quedan parejas por comparar.</span>
        <button type="button" className="btn block" onClick={() => setProposal(true)}>Ver propuesta</button>
      </div>}
      {contra && <p className="t-cap" role="status" style={{ marginTop: 14, color: 'var(--red)' }}>
        Dos respuestas sobre {plural(name(contra), 2)} se contradicen. Se usará un promedio; puedes seguir comparando para aclararlo.</p>}
      <p className="ios-cap">Progreso · pareja {answers + 1}</p>
      <div className="ios-group">
        {prog.map((p) => (
          <div key={p.id} className="ios-row" style={{ minHeight: 44 }}>
            <span className="grow">{p.name}</span>
            <span className={`pill${p.state === 'done' ? ' green' : ''}`} style={{ fontSize: 13 }}>
              {p.state === 'done' ? 'calibrado' : p.state === 'half' ? 'a medias' : 'falta'}</span>
          </div>
        ))}
      </div>
      <p className="ios-foot">Puedes terminar cuando quieras. Las siguientes parejas se acercan al punto de equilibrio.</p>
    </AdminScreen>
  )
}

const round2 = (x: number) => Math.round(x * 100) / 100
