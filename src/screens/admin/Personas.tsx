import { useCallback, useEffect, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { useAdmin, useAdminList, useAdminLog, useAdminOverview, useDevices, useHistory, useHousehold, usePoints, fetchAllForExport, useProfiles, useToday, useZones, type HistoryFilters } from '../../lib/data'
import { useSession } from '../../lib/session'
import { PALETTE } from '../../lib/colors'
import { addDays, ago, dayLabel, shortDate } from '../../lib/dates'
import { haptic, useBack, useGo, useKeyboardInset } from '../../lib/native'
import { errMsg, supabase } from '../../lib/supabase'
import type { FeedLog, Profile, Role, Task } from '../../lib/types'
import { buildCsv, shareCsv } from '../../lib/csv'
import { Avatar } from '../../components/Avatar'
import { Icon } from '../../components/Icon'
import { LogRow } from '../../components/LogRow'
import { Archived, ConfirmSheet, ErrorText, MoveButtons, Stepper } from '../../components/Kit'
import { PinFlow } from '../../components/PinFlow'
import { Sheet, useSheet } from '../../components/Sheet'
import { AdminScreen, useShortcut, useSortable, useWide } from './common'
import { Splash } from '../Start'

// ---------------------------------------------------------------------
// Perfiles (P22)
// ---------------------------------------------------------------------

const mult = (n: number) => 'x' + String(Number(n)).replace('.', ',')

export function AdminProfiles() {
  return useWide() ? <AdminProfilesDesk /> : <AdminProfilesPhone />
}

function AdminProfilesDesk() {
  const { data } = useAdminList<Profile>('profiles')
  const { data: pts } = usePoints()
  const { data: ov } = useAdminOverview()
  const { profileId } = useSession()
  const admin = useAdmin()
  const go = useGo()
  const active = data?.filter((p) => !p.archived) ?? []
  const archived = data?.filter((p) => p.archived) ?? []
  const s = useSortable('profiles', active)
  useShortcut('n', useCallback(() => go('/admin/perfiles/nuevo'), [go]))
  const update = (id: string, ch: Partial<Profile>) => admin.mutate(() => supabase.from('profiles').update(ch).eq('id', id))

  return (
    <AdminScreen title="Perfiles" right={<>
      {active.length > 1 && s.toggle}
      <button type="button" className="btn" onClick={() => go('/admin/perfiles/nuevo')}><Icon name="plus" size={20} stroke={3} /> Nuevo perfil</button>
    </>}>
      <div className="dtable-wrap">
        <table className="dtable">
          <thead><tr><th>Persona</th><th>Rol</th><th>Multiplicador</th><th>PIN</th><th style={{ textAlign: 'right' }}>Totales</th><th style={{ textAlign: 'right' }}>Disponibles</th><th>Entra sin PIN en</th><th /></tr></thead>
          <tbody>
            {s.list.map((p, i) => {
              const pt = pts?.find((x) => x.profile_id === p.id)
              const n = ov?.trusted_devices[p.id] ?? 0
              return (
                <tr key={p.id}>
                  <td><div className="row gap-10"><Avatar name={p.name} color={p.color} size={34} /><span className="t-sm">{p.name}</span></div></td>
                  <td>
                    <select className="cell-input" aria-label={`Rol de ${p.name}`} value={p.role} disabled={p.id === profileId || admin.isPending}
                      onChange={(e) => update(p.id, { role: e.target.value as Role })}>
                      <option value="member">Miembro</option>
                      <option value="admin" disabled={!p.has_pin}>Administración{p.has_pin ? '' : ' (requiere PIN)'}</option>
                    </select>
                  </td>
                  <td>
                    <select className="cell-input" aria-label={`Multiplicador de ${p.name}`} value={String(Number(p.points_multiplier))} disabled={admin.isPending}
                      onChange={(e) => update(p.id, { points_multiplier: Number(e.target.value) })}>
                      {MULTS.map((x) => <option key={x} value={String(x)}>{mult(x)}</option>)}
                    </select>
                  </td>
                  <td className="t-cap" style={{ fontSize: 14 }}>{p.has_pin ? 'Con PIN' : 'Sin PIN'}</td>
                  <td className="num" style={{ textAlign: 'right', fontWeight: 900 }}>{pt?.total ?? '–'}</td>
                  <td className="num" style={{ textAlign: 'right', fontWeight: 800 }}>{pt?.available ?? '–'}</td>
                  <td className="t-cap" style={{ fontSize: 14 }}>{!p.has_pin ? '—' : !ov ? '–' : n === 0 ? 'ningún teléfono' : n === 1 ? '1 teléfono' : `${n} teléfonos`}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {s.sorting
                      ? <MoveButtons index={i} count={s.list.length} name={p.name} onMove={(to) => s.moveTo(i, to)} />
                      : <button type="button" className="btn ghost sm plain" onClick={() => go(`/admin/perfiles/${p.id}`)}>Editar, PIN y color</button>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <ErrorText>{s.error ? errMsg(s.error) : admin.error ? errMsg(admin.error) : null}</ErrorText>
      <p className="t-cap" style={{ paddingTop: 12 }}>Rol y multiplicador se guardan al elegir. El multiplicador solo afecta a los registros nuevos. Para administrar, el perfil necesita PIN.</p>
      <Archived count={archived.length}>
        {archived.map((p) => (
          <div key={p.id} className="card list-row" style={{ opacity: .85 }}>
            <Avatar name={p.name} color={p.color} size={36} />
            <span className="t-sm grow">{p.name}</span>
            <button type="button" className="btn ghost sm plain" onClick={() => admin.mutate(() => supabase.from('profiles').update({ archived: false }).eq('id', p.id))}>Restaurar</button>
          </div>
        ))}
      </Archived>
    </AdminScreen>
  )
}

function AdminProfilesPhone() {
  const { data } = useAdminList<Profile>('profiles')
  const admin = useAdmin()
  const go = useGo()
  const active = data?.filter((p) => !p.archived) ?? []
  const archived = data?.filter((p) => p.archived) ?? []
  const s = useSortable('profiles', active)

  return (
    <AdminScreen title="Perfiles" right={active.length > 1 ? s.toggle : undefined}
      cta={<button type="button" className="btn block lg" onClick={() => { haptic(); go('/admin/perfiles/nuevo') }}><Icon name="plus" size={22} stroke={3.2} /> Nuevo perfil</button>}>
      <div className="stack gap-10">
        {s.list.map((p, i) => (
          <div key={p.id} className="card list-row">
            <Avatar name={p.name} color={p.color} size={44} />
            <button type="button" className="grow stack" style={{ textAlign: 'left', minHeight: 44, justifyContent: 'center' }} disabled={s.sorting}
              onClick={() => { haptic(); go(`/admin/perfiles/${p.id}`) }}>
              <span className="row gap-8"><span className="t-sm">{p.name}</span>{p.role === 'admin' && <span className="pill gold" style={{ fontSize: 11 }}>Admin</span>}</span>
              <span className="t-cap">{p.has_pin ? 'PIN' : 'sin PIN'} · puntos {mult(p.points_multiplier)}</span>
            </button>
            {s.sorting ? <MoveButtons index={i} count={s.list.length} name={p.name} onMove={(to) => s.moveTo(i, to)} /> : <Icon name="next" size={18} />}
          </div>
        ))}
      </div>
      <ErrorText>{s.error ? errMsg(s.error) : null}</ErrorText>
      <p className="t-cap" style={{ paddingTop: 14 }}>El multiplicador de puntos por perfil permite que niños pequeños compitan en condiciones parejas.</p>
      <Archived count={archived.length}>
        {archived.map((p) => (
          <div key={p.id} className="card list-row" style={{ opacity: .85 }}>
            <Avatar name={p.name} color={p.color} size={36} />
            <span className="t-sm grow">{p.name}</span>
            <button type="button" className="btn ghost sm plain" onClick={() => { haptic(); admin.mutate(() => supabase.from('profiles').update({ archived: false }).eq('id', p.id)) }}>Restaurar</button>
          </div>
        ))}
      </Archived>
    </AdminScreen>
  )
}

const MULTS = [0.5, 0.8, 1, 1.2, 1.5, 2, 2.5, 3]

export function AdminProfileEditor() {
  const { id } = useParams()
  const { data } = useAdminList<Profile>('profiles')
  if (id === 'nuevo') return <ProfileForm key="nuevo" />
  if (!data) return <Splash />
  const p = data.find((x) => x.id === id)
  if (!p) return <Navigate to="/admin/perfiles" replace />
  return <ProfileForm key={p.id} profile={p} />
}

function ProfileForm({ profile }: { profile?: Profile }) {
  useKeyboardInset()
  const admin = useAdmin()
  const back = useBack('/admin/perfiles')
  const { profileId } = useSession()
  const [name, setName] = useState(profile?.name ?? '')
  const [color, setColor] = useState(profile?.color ?? PALETTE[1][0])
  const [role, setRole] = useState<Role>(profile?.role ?? 'member')
  const [m, setM] = useState(Number(profile?.points_multiplier ?? 1))
  const [newPin, setNewPin] = useState<string | null>(null)   // solo al crear
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const pinSheet = useSheet('pin-perfil')
  const archive = useSheet('archivar')
  const isSelf = profile?.id === profileId
  const hasPin = profile ? profile.has_pin : newPin != null

  const save = async () => {
    if (!name.trim()) { setErr('Escribe un nombre.'); return }
    if (role === 'admin' && !hasPin) { setErr('Para administrar, el perfil necesita PIN. Ponle uno primero.'); return }
    setErr(null); haptic()
    try {
      if (profile) {
        await admin.mutateAsync(() => supabase.from('profiles').update({ name: name.trim(), color, role, points_multiplier: m }).eq('id', profile.id))
      } else {
        await admin.mutateAsync(() => supabase.rpc('create_profile', { p_name: name.trim(), p_color: color, p_role: role, p_multiplier: m, p_pin: newPin }))
      }
      back()
    } catch (e) { setErr(errMsg(e)) }
  }

  const setPin = async (pin: string | null) => {
    if (!profile) { setNewPin(pin); pinSheet.hide(); return }
    await admin.mutateAsync(() => supabase.rpc('set_profile_pin', { p_profile: profile.id, p_pin: pin }))
    setMsg(pin ? 'PIN guardado.' : 'PIN quitado.')
    pinSheet.hide()
  }

  return (
    <AdminScreen title={profile ? 'Editar perfil' : 'Nuevo perfil'} fallback="/admin/perfiles"
      cta={<button type="button" className="btn block lg" disabled={admin.isPending} onClick={() => void save()}>{admin.isPending ? 'Guardando…' : profile ? 'Guardar' : 'Crear perfil'}</button>}>
      <div className="stack gap-20">
        <div className="stack center"><Avatar name={name || '?'} color={color} size={84} /></div>
        <label className="stack gap-8">
          <span className="field-label">Nombre</span>
          <input className="input" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder="Tomi" autoComplete="off" autoCapitalize="words" enterKeyHint="done" />
        </label>
        <fieldset className="stack gap-8" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="field-label" style={{ marginBottom: 8 }}>Color</legend>
          <div className="row gap-10" style={{ flexWrap: 'wrap' }}>
            {PALETTE.map(([c, d], i) => (
              <button key={c} type="button" aria-label={`Color ${i + 1}`} aria-pressed={color === c} onClick={() => { haptic(); setColor(c) }}
                style={{ width: 44, height: 44, borderRadius: '50%', background: c, boxShadow: `0 3px 0 ${d}`,
                  outline: color === c ? '3px solid var(--ink)' : 'none', outlineOffset: 3 }} />
            ))}
          </div>
        </fieldset>
        <div className="stack gap-8">
          <span className="field-label">Rol</span>
          <div className="seg" role="group" aria-label="Rol">
            <button type="button" aria-pressed={role === 'member'} disabled={isSelf} onClick={() => { haptic(); setRole('member') }}>Miembro</button>
            <button type="button" aria-pressed={role === 'admin'} onClick={() => { haptic(); setRole('admin') }}>Administración</button>
          </div>
          {isSelf && <span className="t-cap">No puedes quitarte el rol a ti. Pídeselo a otra persona que administre.</span>}
        </div>
        <div className="stack gap-8">
          <span className="field-label">Multiplicador de puntos</span>
          <div className="chips" role="group" aria-label="Multiplicador">
            {MULTS.map((x) => <button key={x} type="button" className="chip" aria-pressed={m === x} onClick={() => { haptic(); setM(x) }}>{mult(x)}</button>)}
          </div>
          {profile && m !== Number(profile.points_multiplier) && <span className="t-cap">Solo afecta a los registros nuevos.</span>}
        </div>
        <div className="stack gap-8">
          <span className="field-label">PIN</span>
          <div className="row gap-10" style={{ flexWrap: 'wrap' }}>
            <span className="pill">{hasPin ? 'Con PIN' : 'Sin PIN'}</span>
            <button type="button" className="btn ghost sm plain" onClick={() => { haptic(); setMsg(null); pinSheet.show() }}>
              <Icon name="lock" size={18} /> {hasPin ? 'Cambiar PIN' : 'Poner PIN'}
            </button>
            {hasPin && role !== 'admin' && (
              <button type="button" className="btn ghost sm plain" disabled={admin.isPending} onClick={() => { haptic(); void setPin(null).catch((e) => setErr(errMsg(e))) }}>Quitar PIN</button>
            )}
          </div>
          {msg && <span className="t-cap" role="status">{msg}</span>}
        </div>
        <ErrorText>{err}</ErrorText>
        {profile && !isSelf && (
          <button type="button" className="btn danger block plain" onClick={() => { haptic(); archive.show() }}>Archivar perfil</button>
        )}
      </div>

      <Sheet open={pinSheet.open} onClose={pinSheet.hide} label="PIN del perfil">
        <div className="stack gap-12">
          <h2 className="t-lg">PIN de {name || 'este perfil'}</h2>
          {pinSheet.open && <PinFlow onDone={setPin} />}
        </div>
      </Sheet>
      {profile && (
        <ConfirmSheet name="archivar" title={`¿Archivar a ${profile.name}?`} confirm="Archivar" danger
          body="Deja de aparecer en el ranking y en «¿Quién eres?». Sus registros y puntos se conservan y puedes restaurarlo desde la lista."
          onConfirm={async () => {
            await admin.mutateAsync(() => supabase.from('profiles').update({ archived: true }).eq('id', profile.id))
            setTimeout(back, 300)
          }} />
      )}
    </AdminScreen>
  )
}

// ---------------------------------------------------------------------
// Registros (P23): editar puntos y zona, o eliminar
// ---------------------------------------------------------------------

type Range = '7' | '30' | 'todo'

export function AdminLogs() {
  return useWide() ? <AdminLogsDesk /> : <AdminLogsPhone />
}

/** Texto de las respuestas de un registro, con los nombres actuales de zonas y opciones. */
function answersText(l: FeedLog, task: Task | undefined, zoneName: (id: string | null) => string | undefined) {
  const parts: string[] = []
  if (l.zone_id) parts.push(zoneName(l.zone_id) ?? 'Zona archivada')
  for (const f of task?.task_fields ?? []) {
    const a = l.answers?.[f.id]
    if (a === undefined || f.kind === 'zone' || f.kind === 'note') continue
    if (f.kind === 'yesno') parts.push(`${f.label} ${a ? 'Sí' : 'No'}`)
    else parts.push(f.options?.find((o) => o.id === a)?.label ?? '?')
  }
  if (l.note) parts.push(`«${l.note}»`)
  return parts.join(' · ') || '—'
}

function LogPointsCell({ log }: { log: FeedLog }) {
  const { save } = useAdminLog()
  const [v, setV] = useState(String(log.points))
  useEffect(() => { setV(String(log.points)) }, [log.points])
  const commit = () => {
    const n = Math.min(10000, Math.max(0, parseInt(v, 10) || 0))
    setV(String(n))
    if (n !== log.points) save.mutate({ id: log.id, points: n, zone_id: log.zone_id })
  }
  return <input className="cell-input num" inputMode="numeric" aria-label={`Puntos de ${log.task_name}`} value={v}
    onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} onBlur={commit}
    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
}

function AdminLogsDesk() {
  const { data: profiles } = useProfiles()
  const { data: tasks } = useAdminList<Task>('tasks')
  const { data: zones } = useZones()
  const { data: house } = useHousehold()
  const { today } = useToday()
  const { removeMany, zoneMany } = useAdminLog()
  const [person, setPerson] = useState('')
  const [task, setTask] = useState('')
  const [range, setRange] = useState<Range>('7')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [confirm, setConfirm] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const f: HistoryFilters = { profile: person || undefined, task: task || undefined, from: range === 'todo' ? undefined : addDays(today, range === '7' ? -6 : -29) }
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading } = useHistory(f, true)
  const logs = data?.pages.flat() ?? []
  const name = (id: string | null | undefined) => profiles?.find((p) => p.id === id)?.name
  const zoneName = (id: string | null) => zones?.find((z) => z.id === id)?.name
  const sel = logs.filter((l) => picked.has(l.id))
  const toggle = (id: string) => { const n = new Set(picked); if (n.has(id)) n.delete(id); else n.add(id); setPicked(n); setConfirm(false) }
  const allOn = logs.length > 0 && sel.length === logs.length
  const busy = removeMany.isPending || zoneMany.isPending

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null)
    try { await fn(); setMsg(ok); setPicked(new Set()); setConfirm(false) } catch (e) { setMsg(errMsg(e)) }
  }
  const exportCsv = async () => {
    if (!profiles || !tasks || !zones) return
    setMsg(null)
    try {
      const all = await fetchAllForExport(f)
      if (!all.length) { setMsg('No hay registros con estos filtros.'); return }
      await shareCsv(buildCsv(all, { profiles, tasks, zones, tz: house?.timezone ?? 'America/Santiago' }), `pancakes-registros-${today}.csv`)
      setMsg(`${all.length} registros exportados.`)
    } catch (e) { setMsg(errMsg(e)) }
  }

  return (
    <AdminScreen title="Registros" right={<>
      <select className="input" style={{ width: 'auto', height: 44 }} aria-label="Persona" value={person} onChange={(e) => { setPerson(e.target.value); setPicked(new Set()) }}>
        <option value="">Todas las personas</option>
        {profiles?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <select className="input" style={{ width: 'auto', height: 44 }} aria-label="Tarea" value={task} onChange={(e) => { setTask(e.target.value); setPicked(new Set()) }}>
        <option value="">Todas las tareas</option>
        {tasks?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <div className="seg" role="group" aria-label="Periodo" style={{ width: 'auto' }}>
        {([['7', '7 días'], ['30', '30 días'], ['todo', 'Todo']] as [Range, string][]).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={range === k} onClick={() => { setRange(k); setPicked(new Set()) }}>{l}</button>
        ))}
      </div>
      <button type="button" className="btn ghost plain" onClick={() => void exportCsv()}>Exportar CSV</button>
    </>}>
      {sel.length > 0 && (
        <div className="bulk-bar" role="region" aria-label="Acciones sobre la selección">
          <b>{sel.length} seleccionados</b>
          <span className="grow">Total <b className="num">{sel.reduce((a, l) => a + l.points, 0)}</b> puntos</span>
          <select className="input" style={{ width: 'auto', height: 40 }} aria-label="Cambiar zona" value="" disabled={busy}
            onChange={(e) => { const z = e.target.value; if (!z) return; void run(() => zoneMany.mutateAsync({ ids: sel.map((l) => l.id), zone_id: z === 'none' ? null : z }), 'Zona actualizada.') }}>
            <option value="">Cambiar zona…</option>
            <option value="none">Sin zona</option>
            {zones?.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
          {confirm
            ? <button type="button" className="btn danger sm" disabled={busy} onClick={() => void run(() => removeMany.mutateAsync(sel.map((l) => l.id)), 'Registros eliminados.')}>
                {removeMany.isPending ? 'Eliminando…' : `Sí, eliminar ${sel.length}`}</button>
            : <button type="button" className="btn danger sm plain" onClick={() => setConfirm(true)}>Eliminar</button>}
          <button type="button" className="btn ghost sm plain" onClick={() => { setPicked(new Set()); setConfirm(false) }}>Quitar selección</button>
        </div>
      )}
      {msg && <p className="t-cap" role="status" style={{ paddingBottom: 8 }}>{msg}</p>}
      <div className="dtable-wrap">
        <table className="dtable">
          <thead><tr>
            <th style={{ width: 36 }}><input type="checkbox" aria-label="Seleccionar todos" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(logs.map((l) => l.id)))} style={{ width: 20, height: 20 }} /></th>
            <th>Cuándo</th><th>Persona</th><th>Tarea</th><th>Respuestas</th><th>Aprobó</th><th style={{ width: 90 }}>Puntos</th>
          </tr></thead>
          <tbody>
            {logs.map((l) => (
              <tr key={l.id} className={picked.has(l.id) ? 'picked' : ''}>
                <td><input type="checkbox" aria-label={`Seleccionar ${l.task_name}`} checked={picked.has(l.id)} onChange={() => toggle(l.id)} style={{ width: 20, height: 20 }} /></td>
                <td className="t-cap" style={{ fontSize: 14, whiteSpace: 'nowrap' }}>{dayLabel(l.logged_on)} · {new Date(l.created_at).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', timeZone: house?.timezone })}</td>
                <td className="t-sm">{name(l.profile_id) ?? 'Perfil archivado'}</td>
                <td style={{ fontWeight: 700 }}>{l.task_name}{l.featured && <span className="pill gold" style={{ fontSize: 11, marginLeft: 6 }}>destacada</span>}</td>
                <td className="t-cap" style={{ fontSize: 14 }}>{answersText(l, tasks?.find((t) => t.id === l.task_id), zoneName)}</td>
                <td className="t-cap" style={{ fontSize: 14 }}>{l.approved_by ? name(l.approved_by) ?? '—' : '—'}</td>
                <td><LogPointsCell log={l} /></td>
              </tr>
            ))}
            {isLoading && <tr><td colSpan={7}><div className="skeleton" style={{ height: 120 }} /></td></tr>}
            {!isLoading && logs.length === 0 && <tr><td colSpan={7} className="t-cap">No hay registros con estos filtros.</td></tr>}
          </tbody>
        </table>
      </div>
      {hasNextPage && (
        <button type="button" className="btn ghost plain" style={{ marginTop: 14 }} disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
          {isFetchingNextPage ? 'Cargando…' : `Cargar más (mostrando ${logs.length})`}
        </button>
      )}
    </AdminScreen>
  )
}

function AdminLogsPhone() {
  const { data: profiles } = useProfiles()
  const { today } = useToday()
  const [person, setPerson] = useState('')
  const [range, setRange] = useState<Range>('7')
  const f: HistoryFilters = { profile: person || undefined, from: range === 'todo' ? undefined : addDays(today, range === '7' ? -6 : -29) }
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading } = useHistory(f)
  const sheet = useSheet('registro')
  const [editing, setEditing] = useState<FeedLog | null>(null)
  const logs = data?.pages.flat() ?? []
  const who = profiles?.find((p) => p.id === person)

  return (
    <AdminScreen title="Registros">
      <div className="row gap-10" style={{ flexWrap: 'wrap', paddingBottom: 12 }}>
        <label className="chip" style={{ position: 'relative' }}>
          {who ? who.name : 'Personas: todas'} <Icon name="next" size={16} />
          <select value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Persona"
            style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%' }}>
            <option value="">Todas</option>
            {profiles?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>
      <div className="seg" role="group" aria-label="Periodo">
        {([['7', 'Últimos 7 días'], ['30', '30 días'], ['todo', 'Todo']] as [Range, string][]).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={range === k} onClick={() => { haptic(); setRange(k) }}>{l}</button>
        ))}
      </div>
      <div className="card stack" style={{ padding: '4px 14px', marginTop: 14 }}>
        {isLoading && <div className="skeleton" style={{ height: 160, margin: '10px 0' }} />}
        {logs.map((l, i) => (
          <button key={l.id} type="button" style={{ display: 'block', width: '100%', textAlign: 'left', borderTop: i ? '2px solid var(--line-soft)' : undefined, padding: '4px 0' }}
            onClick={() => { haptic(); setEditing(l); sheet.show() }} aria-label={`Editar ${l.task_name}`}>
            <LogRow log={l} />
            <span className="t-cap" style={{ display: 'block', paddingLeft: 52, marginTop: -4 }}>{shortDate(l.logged_on)}</span>
          </button>
        ))}
        {!isLoading && logs.length === 0 && <p className="t-body mute" style={{ padding: '14px 0' }}>No hay registros en este periodo.</p>}
      </div>
      {hasNextPage && (
        <button type="button" className="btn ghost block plain" style={{ marginTop: 14 }} disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
          {isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
        </button>
      )}
      <LogEditor key={editing?.id ?? 'none'} log={editing} />
    </AdminScreen>
  )
}

function LogEditor({ log }: { log: FeedLog | null }) {
  const sheet = useSheet('registro')
  const { data: zones } = useZones()
  const { data: profiles } = useProfiles()
  const { save, remove } = useAdminLog()
  const [points, setPoints] = useState(log?.points ?? 0)
  const [zone, setZone] = useState<string | null>(log?.zone_id ?? null)
  const [confirming, setConfirming] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  if (!log) return null
  const who = profiles?.find((p) => p.id === log.profile_id)
  const busy = save.isPending || remove.isPending
  const run = async (fn: () => Promise<unknown>) => {
    setErr(null); haptic()
    try { await fn(); sheet.hide() } catch (e) { setErr(errMsg(e)) }
  }
  return (
    <Sheet open={sheet.open} onClose={sheet.hide} label="Editar registro">
      <div className="stack gap-16">
        <div>
          <h2 className="t-lg">{log.task_name}</h2>
          <p className="t-cap">{who?.name ?? 'Alguien'} · {dayLabel(log.logged_on)}{log.featured ? ' · destacada' : ''}</p>
        </div>
        {zones && zones.length > 0 && (
          <div className="stack gap-8">
            <span className="field-label">Zona</span>
            <div className="chips" role="group" aria-label="Zona">
              <button type="button" className="chip" aria-pressed={zone === null} onClick={() => { haptic(); setZone(null) }}>Sin zona</button>
              {zones.map((z) => <button key={z.id} type="button" className="chip" aria-pressed={zone === z.id} onClick={() => { haptic(); setZone(z.id) }}>{z.name}</button>)}
            </div>
          </div>
        )}
        <div className="stack gap-8">
          <span className="field-label">Puntos otorgados</span>
          <Stepper label="Puntos" value={points} min={0} max={10000} onChange={setPoints} />
          <span className="t-cap">Base {log.base_points} × {String(Number(log.multiplier)).replace('.', ',')}. El ranking se ajusta solo.</span>
        </div>
        <ErrorText>{err}</ErrorText>
        <button type="button" className="btn block" disabled={busy} onClick={() => void run(() => save.mutateAsync({ id: log.id, points, zone_id: zone }))}>
          {save.isPending ? 'Guardando…' : 'Guardar'}
        </button>
        {confirming
          ? <button type="button" className="btn danger block" disabled={busy} onClick={() => void run(() => remove.mutateAsync(log.id))}>
              {remove.isPending ? 'Eliminando…' : 'Sí, eliminar el registro'}
            </button>
          : <button type="button" className="btn danger block plain" onClick={() => { haptic(); setConfirming(true) }}>Eliminar</button>}
      </div>
    </Sheet>
  )
}

// ---------------------------------------------------------------------
// Teléfonos vinculados
// ---------------------------------------------------------------------

export function AdminDevices() {
  const { data: devices } = useDevices()
  const { data: profiles } = useProfiles()
  const admin = useAdmin()
  const unlink = useSheet('desvincular')
  const resetAll = useSheet('nuevo-codigo')
  const [mine, setMine] = useState<string | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setMine(data.session?.user.id ?? null)) }, [])

  const newCode = async (revoke: boolean) => {
    setErr(null)
    try { setCode(await admin.mutateAsync(() => supabase.rpc('regenerate_join_code', { p_revoke_others: revoke })) as string) }
    catch (e) { setErr(errMsg(e)); throw e }
  }

  return (
    <AdminScreen title="Teléfonos">
      <p className="t-cap" style={{ paddingBottom: 12 }}>Cada teléfono que entró con el código de la casa. Al desvincular uno, tendrá que volver a escribir el código.</p>
      <div className="stack gap-10">
        {!devices && <div className="card skeleton" style={{ height: 140, border: 0, boxShadow: 'none' }} />}
        {devices?.map((d) => {
          const p = profiles?.find((x) => x.id === d.active_profile_id)
          const self = d.user_id === mine
          return (
            <div key={d.user_id} className="card list-row">
              {p ? <Avatar name={p.name} color={p.color} size={40} /> : <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'var(--line-soft)', flex: 'none' }} />}
              <div className="grow">
                <div className="row gap-8"><span className="t-sm">{d.label || 'Teléfono'}</span>{self && <span className="pill green" style={{ fontSize: 11 }}>Este</span>}</div>
                <div className="t-cap">{p ? `Perfil: ${p.name}` : 'Sin perfil abierto'} · activo {ago(d.last_seen_at)}</div>
              </div>
              {!self && <button type="button" className="btn ghost sm plain" onClick={() => { haptic(); setTarget(d.user_id); unlink.show() }}>Desvincular</button>}
            </div>
          )
        })}
      </div>

      <div className="card stack gap-10" style={{ padding: 14, marginTop: 20 }}>
        <div className="t-sm">Código para vincular</div>
        <p className="t-cap">Al crear uno nuevo, el anterior deja de servir. Los teléfonos ya vinculados siguen funcionando, salvo que elijas desvincularlos.</p>
        {code && <div className="t-xl num selectable" style={{ letterSpacing: 4, textAlign: 'center' }}>{code}</div>}
        <button type="button" className="btn ghost sm plain" disabled={admin.isPending} onClick={() => { haptic(); void newCode(false).catch(() => {}) }}>
          <Icon name="key" size={18} /> Crear código nuevo
        </button>
        <button type="button" className="btn danger sm plain" onClick={() => { haptic(); resetAll.show() }}>Crear código y desvincular los demás</button>
        <ErrorText>{err}</ErrorText>
      </div>

      <ConfirmSheet name="desvincular" title="¿Desvincular este teléfono?" confirm="Desvincular" danger
        body="Tendrá que escribir el código de la casa para volver a entrar. Sus registros no se borran."
        onConfirm={() => admin.mutateAsync(() => supabase.from('devices').delete().eq('user_id', target!))} />
      <ConfirmSheet name="nuevo-codigo" title="¿Desvincular todos los demás teléfonos?" confirm="Crear código y desvincular" danger
        body="Úsalo si el código se compartió con quien no debía. Solo este teléfono queda vinculado; los demás tendrán que escribir el código nuevo."
        onConfirm={() => newCode(true)} />
    </AdminScreen>
  )
}
