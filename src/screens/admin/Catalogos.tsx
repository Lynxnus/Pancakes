import { useState } from 'react'
import { useAdmin, useAdminList, useAdminOverview, useHousehold, usePoints, useProfiles, useRedemptions, useTasks, useToday } from '../../lib/data'
import { haptic, useBack, useKeyboardInset } from '../../lib/native'
import { fmt } from '../../lib/points'
import { ago } from '../../lib/dates'
import { errMsg, supabase } from '../../lib/supabase'
import type { Redemption, Reward, Zone } from '../../lib/types'
import { Icon, TaskTile } from '../../components/Icon'
import { Archived, ConfirmSheet, ErrorText, MoveButtons, Stepper } from '../../components/Kit'
import { Sheet, useSheet } from '../../components/Sheet'
import { AdminScreen, useSortable, useWide } from './common'

// ---------------------------------------------------------------------
// Zonas (P19)
// ---------------------------------------------------------------------

export function AdminZones() {
  const { data } = useAdminList<Zone>('zones')
  const { data: ov } = useAdminOverview()
  const admin = useAdmin()
  const sheet = useSheet('zona')
  const [editing, setEditing] = useState<Zone | null>(null)
  const active = data?.filter((z) => !z.archived) ?? []
  const archived = data?.filter((z) => z.archived) ?? []
  const s = useSortable('zones', active)
  const open = (z: Zone | null) => { haptic(); setEditing(z); sheet.show() }

  return (
    <AdminScreen title="Zonas de la casa" right={active.length > 1 ? s.toggle : undefined}
      cta={<button type="button" className="btn block lg" onClick={() => open(null)}><Icon name="plus" size={22} stroke={3.2} /> Agregar zona</button>}>
      <p className="t-cap" style={{ paddingBottom: 12 }}>Todas las tareas con pregunta de zona usan este catálogo.</p>
      <div className="stack gap-10">
        {s.list.map((z, i) => (
          <div key={z.id} className="card list-row">
            <button type="button" className="grow t-sm" style={{ textAlign: 'left', minHeight: 44 }} disabled={s.sorting} onClick={() => open(z)}>{z.name}</button>
            {ov && !s.sorting && <span className="t-cap num">{ov.zone_uses[z.id] ?? 0} registros</span>}
            {s.sorting ? <MoveButtons index={i} count={s.list.length} name={z.name} onMove={(to) => s.moveTo(i, to)} /> : <Icon name="next" size={18} />}
          </div>
        ))}
      </div>
      <ErrorText>{s.error ? errMsg(s.error) : null}</ErrorText>
      <Archived count={archived.length}>
        {archived.map((z) => (
          <div key={z.id} className="card list-row" style={{ opacity: .85 }}>
            <span className="t-sm grow">{z.name}</span>
            <button type="button" className="btn ghost sm plain" onClick={() => { haptic(); admin.mutate(() => supabase.from('zones').update({ archived: false }).eq('id', z.id)) }}>Restaurar</button>
          </div>
        ))}
      </Archived>
      <NameSheet sheetName="zona" key={editing?.id ?? 'nueva'} title={editing ? 'Editar zona' : 'Nueva zona'} initial={editing?.name ?? ''} max={30}
        placeholder="Cocina, Patio, Pieza de Tomi…"
        onSave={(name) => admin.mutateAsync(() => editing
          ? supabase.from('zones').update({ name }).eq('id', editing.id)
          : supabase.from('zones').insert({ name, sort_order: active.length }))}
        onArchive={editing ? () => admin.mutateAsync(() => supabase.from('zones').update({ archived: true }).eq('id', editing.id)) : undefined}
        archiveNote="Los registros anteriores conservan su zona." />
    </AdminScreen>
  )
}

/** Hoja con un nombre (y opcionalmente un costo) para zonas y premios. */
function NameSheet({ sheetName, title, initial, max, placeholder, onSave, onArchive, archiveNote, cost }: {
  sheetName: string; title: string; initial: string; max: number; placeholder: string
  onSave: (name: string, cost: number) => Promise<unknown>; onArchive?: () => Promise<unknown>; archiveNote: string
  cost?: number
}) {
  useKeyboardInset()
  const sheet = useSheet(sheetName)
  const [name, setName] = useState(initial)
  const [value, setValue] = useState(cost ?? 100)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null)
    try { await fn(); sheet.hide() } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  return (
    <Sheet open={sheet.open} onClose={sheet.hide} label={title}>
      <form className="stack gap-16" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void run(() => onSave(name.trim(), value)) }}>
        <h2 className="t-lg">{title}</h2>
        <label className="stack gap-8">
          <span className="field-label">Nombre</span>
          <input className="input" value={name} maxLength={max} placeholder={placeholder} autoComplete="off" enterKeyHint="done"
            onChange={(e) => setName(e.target.value)} />
        </label>
        {cost != null && (
          <div className="stack gap-8">
            <span className="field-label">Costo en puntos</span>
            <Stepper label="Costo" value={value} min={1} max={100000} step={10} onChange={setValue} />
          </div>
        )}
        <ErrorText>{err}</ErrorText>
        <button type="submit" className="btn block" disabled={busy || !name.trim()}>{busy ? 'Guardando…' : 'Guardar'}</button>
        {onArchive && (
          <>
            <button type="button" className="btn danger block plain" disabled={busy} onClick={() => void run(onArchive)}>Archivar</button>
            <p className="t-cap" style={{ textAlign: 'center' }}>{archiveNote} Puedes restaurarlo desde la lista.</p>
          </>
        )}
      </form>
    </Sheet>
  )
}

// ---------------------------------------------------------------------
// Premios (P20) y canjes recientes
// ---------------------------------------------------------------------

export function AdminRewards() {
  const wide = useWide()
  const { data: pts } = usePoints()
  const { data } = useAdminList<Reward>('rewards')
  const { data: recent } = useRedemptions(null, 30)
  const { data: profiles } = useProfiles()
  const admin = useAdmin()
  const sheet = useSheet('premio')
  const cancel = useSheet('anular')
  const [editing, setEditing] = useState<Reward | null>(null)
  const [voiding, setVoiding] = useState<Redemption | null>(null)
  const active = data?.filter((r) => !r.archived) ?? []
  const archived = data?.filter((r) => r.archived) ?? []
  const s = useSortable('rewards', active)
  const open = (r: Reward | null) => { haptic(); setEditing(r); sheet.show() }
  const canRedeem = (cost: number) => {
    if (!pts || !profiles) return ''
    const who = profiles.filter((p) => (pts.find((x) => x.profile_id === p.id)?.available ?? 0) >= cost).map((p) => p.name)
    return who.length ? `Pueden canjearlo hoy: ${who.join(', ')}` : 'Nadie alcanza todavía'
  }

  return (
    <AdminScreen title="Premios" right={active.length > 1 ? s.toggle : undefined}
      cta={<button type="button" className="btn block lg" onClick={() => open(null)}><Icon name="plus" size={22} stroke={3.2} /> Nuevo premio</button>}>
      <div className={wide ? 'desk-split' : ''}>
      <div className={wide ? 'desk-list stack gap-10' : 'stack gap-10'}>
        {s.list.map((r, i) => (
          <div key={r.id} className="card list-row">
            <button type="button" className="grow stack" style={{ textAlign: 'left', minHeight: 44, justifyContent: 'center' }} disabled={s.sorting} onClick={() => open(r)}>
              <span className="t-sm">{r.name}</span>
              <span className="t-cap">{canRedeem(r.cost)}</span>
            </button>
            {s.sorting ? <MoveButtons index={i} count={s.list.length} name={r.name} onMove={(to) => s.moveTo(i, to)} /> : <span className="pill num">{fmt(r.cost)} pts</span>}
          </div>
        ))}
      <ErrorText>{s.error ? errMsg(s.error) : null}</ErrorText>
      <Archived count={archived.length}>
        {archived.map((r) => (
          <div key={r.id} className="card list-row" style={{ opacity: .85 }}>
            <span className="t-sm grow">{r.name}</span>
            <button type="button" className="btn ghost sm plain" onClick={() => { haptic(); admin.mutate(() => supabase.from('rewards').update({ archived: false }).eq('id', r.id)) }}>Restaurar</button>
          </div>
        ))}
      </Archived>

      </div>
      {recent && recent.length > 0 && <div style={wide ? { flex: '2 1 320px', minWidth: 0 } : undefined}>
        <h2 className="t-label" style={{ padding: wide ? '0 0 10px' : '24px 0 10px' }}>Canjes recientes</h2>
        <div className="card stack" style={{ padding: '4px 14px' }}>
          {recent.map((x, i) => (
            <div key={x.id} className="row gap-10" style={{ minHeight: 52, borderTop: i ? '2px solid var(--line-soft)' : undefined }}>
              <div className="grow">
                <div className="t-sm">{x.reward_name}</div>
                <div className="t-cap">{profiles?.find((p) => p.id === x.profile_id)?.name ?? 'Alguien'} · {ago(x.created_at)} · {fmt(x.cost)} pts</div>
              </div>
              <button type="button" className="btn ghost sm plain" onClick={() => { haptic(); setVoiding(x); cancel.show() }}>Anular</button>
            </div>
          ))}
        </div>
      </div>}
      </div>

      <NameSheet sheetName="premio" key={editing?.id ?? 'nuevo'} title={editing ? 'Editar premio' : 'Nuevo premio'}
        initial={editing?.name ?? ''} max={50} placeholder="Elegir la película" cost={editing?.cost ?? 100}
        onSave={(name, cost) => admin.mutateAsync(() => editing
          ? supabase.from('rewards').update({ name, cost }).eq('id', editing.id)
          : supabase.from('rewards').insert({ name, cost, sort_order: active.length }))}
        onArchive={editing ? () => admin.mutateAsync(() => supabase.from('rewards').update({ archived: true }).eq('id', editing.id)) : undefined}
        archiveNote="Los canjes anteriores se conservan." />
      <ConfirmSheet name="anular" title={voiding ? `¿Anular «${voiding.reward_name}»?` : 'Anular canje'} confirm="Anular canje" danger
        body="Se borra el canje y sus puntos vuelven a quedar disponibles. Úsalo si se canjeó por error."
        onConfirm={async () => { if (voiding) await admin.mutateAsync(() => supabase.from('redemptions').delete().eq('id', voiding.id)) }} />
    </AdminScreen>
  )
}

// ---------------------------------------------------------------------
// Tarea destacada (P21)
// ---------------------------------------------------------------------

const MULTS = [1.5, 2, 3]

export function AdminFeatured() {
  const { data: house } = useHousehold()
  const { data: tasks } = useTasks()
  const { today } = useToday()
  const admin = useAdmin()
  const back = useBack('/admin')
  const current = house?.featured_on === today ? house.featured_task_id : null
  const [task, setTask] = useState<string | null>(current)
  const [mult, setMult] = useState<number>(Number(house?.featured_multiplier ?? 2))
  const [err, setErr] = useState<string | null>(null)
  const picked = tasks?.find((t) => t.id === task)

  const save = async (taskId: string | null) => {
    setErr(null); haptic()
    try {
      await admin.mutateAsync(() => supabase.from('household')
        .update(taskId ? { featured_task_id: taskId, featured_multiplier: mult, featured_on: today } : { featured_on: null }).eq('id', 1))
      back()
    } catch (e) { setErr(errMsg(e)) }
  }

  return (
    <AdminScreen title="Tarea destacada"
      cta={<button type="button" className="btn block lg" disabled={!task || admin.isPending} onClick={() => void save(task)}>{admin.isPending ? 'Guardando…' : 'Guardar'}</button>}>
      <p className="t-cap" style={{ paddingBottom: 12 }}>Elige una tarea para hoy y cuánto multiplica sus puntos. Vale solo por hoy.</p>
      <div className="stack gap-10" role="radiogroup" aria-label="Tarea">
        {tasks?.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={task === t.id} className="card tap list-row"
            style={{ borderColor: task === t.id ? 'var(--sec)' : undefined, boxShadow: task === t.id ? '0 3px 0 var(--sec)' : undefined }}
            onClick={() => { haptic(); setTask(t.id) }}>
            <TaskTile icon={t.icon} seed={t.id} size={40} radius={12} />
            <span className="t-sm grow">{t.name}</span>
            <span className="pill num">{t.points} pts</span>
            {task === t.id && <Icon name="check" size={20} color="var(--sec-d)" stroke={3.2} />}
          </button>
        ))}
      </div>
      <h2 className="field-label" style={{ padding: '20px 0 10px' }}>Multiplicador</h2>
      <div className="seg" role="group" aria-label="Multiplicador">
        {MULTS.map((m) => <button key={m} type="button" aria-pressed={mult === m} onClick={() => { haptic(); setMult(m) }}>x{String(m).replace('.', ',')}</button>)}
      </div>
      {picked && <p className="t-sm" style={{ paddingTop: 12 }}>{picked.name}: {picked.points} pasa a {Math.max(1, Math.round(picked.points * mult))} pts</p>}
      <p className="t-cap" style={{ paddingTop: 6 }}>También se aplica el multiplicador de cada perfil.</p>
      <ErrorText>{err}</ErrorText>
      {current && (
        <button type="button" className="btn ghost block plain" style={{ marginTop: 16 }} disabled={admin.isPending} onClick={() => void save(null)}>
          Quitar la destacada de hoy
        </button>
      )}
    </AdminScreen>
  )
}
