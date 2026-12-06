import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  fetchAllForExport, useDailyActivity, useDayLogs, useHistory, useProfiles, useStats, useTasks, useToday, useZones,
  type HistoryFilters,
} from '../lib/data'
import { addDays, addMonths, dayLabel, monthEnd, monthLabel, monthStart, weekdayMon } from '../lib/dates'
import { colorSet } from '../lib/colors'
import { fmt } from '../lib/points'
import { buildCsv, shareCsv } from '../lib/csv'
import { haptic, useEnterClass } from '../lib/native'
import { errMsg } from '../lib/supabase'
import type { Profile } from '../lib/types'
import { MeButton } from '../components/ProfileSheets'
import { Avatar } from '../components/Avatar'
import { Icon, TaskTile } from '../components/Icon'
import { LogRow } from '../components/LogRow'

type View = 'mapa' | 'tareas' | 'zonas' | 'historial'
const VIEWS: [View, string][] = [['mapa', 'Mapa'], ['tareas', 'Tareas'], ['zonas', 'Zonas'], ['historial', 'Historial']]

/** Estado de la pestaña en la URL: volver atrás y recargar conservan la vista y los filtros. */
function useParam(key: string, def = '') {
  const [params, setParams] = useSearchParams()
  const value = params.get(key) ?? def
  const set = (v: string | null) => setParams((p) => {
    const n = new URLSearchParams(p)
    if (v == null || v === '' || v === def) n.delete(key); else n.set(key, v)
    return n
  }, { replace: true })
  return [value, set] as const
}

export function Mapa() {
  const [view, setView] = useParam('v', 'mapa')
  const enter = useEnterClass('mapa')
  return (
    <main className={`screen with-tabs ui ${enter}`} style={{ paddingTop: 0 }}>
      <div className="large-title row gap-12"><h1 className="grow">Mapa de ayuda</h1><MeButton size={40} /></div>
      <div className="seg" role="group" aria-label="Vista" style={{ marginTop: 4 }}>
        {VIEWS.map(([k, l]) => (
          <button key={k} type="button" aria-pressed={view === k} style={{ fontSize: 14 }}
            onClick={() => { haptic(); setView(k) }}>{l}</button>
        ))}
      </div>
      <div style={{ paddingTop: 16 }}>
        {view === 'mapa' && <HeatView />}
        {view === 'tareas' && <TasksView />}
        {view === 'zonas' && <ZonesView />}
        {view === 'historial' && <HistoryView />}
      </div>
    </main>
  )
}

// ---------------------------------------------------------------------
// Mapa de calor
// ---------------------------------------------------------------------

// Una sola tonalidad (verde de la marca), de claro a oscuro. El número del día siempre visible.
const HEAT = ['#EDEDED', '#D7F5B5', '#A6E36A', '#58CC02', '#2F7A00']
const HEAT_INK = ['#6B6B6B', '#2B4A12', '#1F3A0A', '#14300A', '#FFFFFF']

function HeatView() {
  const { today } = useToday()
  const [month, setMonth] = useParam('m', monthStart(today))
  const [day, setDay] = useParam('d', '')
  const end = monthEnd(month)
  const { data, isLoading } = useDailyActivity(month, end)
  const byDay = useMemo(() => new Map(data?.map((d) => [d.day, d]) ?? []), [data])
  const max = Math.max(1, ...(data?.map((d) => d.points) ?? [0]))
  const isCurrent = month === monthStart(today)
  const selected = day || (isCurrent ? today : '')

  const cells: (string | null)[] = []
  for (let i = 0; i < weekdayMon(month); i++) cells.push(null)
  for (let d = month; d <= end; d = addDays(d, 1)) cells.push(d)

  const total = data?.reduce((a, d) => ({ logs: a.logs + d.logs, points: a.points + d.points }), { logs: 0, points: 0 })

  return (
    <div className="stack gap-12">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="iconbtn" aria-label="Mes anterior" onClick={() => { haptic(); setMonth(addMonths(month, -1)); setDay(null) }}>
          <Icon name="back" size={22} />
        </button>
        <div className="stack center">
          <div className="t-md">{monthLabel(month)}</div>
          <div className="t-cap num">{total ? `${fmt(total.logs)} registros · ${fmt(total.points)} pts` : ' '}</div>
        </div>
        <button type="button" className="iconbtn" aria-label="Mes siguiente" disabled={isCurrent} style={{ opacity: isCurrent ? .35 : 1 }}
          onClick={() => { haptic(); setMonth(addMonths(month, 1)); setDay(null) }}>
          <Icon name="next" size={22} />
        </button>
      </div>

      <div role="grid" aria-label={`Ayuda por día, ${monthLabel(month)}`}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6, marginBottom: 6 }}>
          {'LMMJVSD'.split('').map((d, i) => <div key={i} className="t-cap" style={{ textAlign: 'center', fontWeight: 900 }}>{d}</div>)}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
          {cells.map((d, i) => {
            if (!d) return <div key={i} />
            const a = byDay.get(d)
            const lvl = !a ? 0 : Math.min(4, Math.max(1, Math.ceil((a.points / max) * 4)))
            const future = d > today
            const sel = d === selected
            return (
              <button key={d} type="button" disabled={future || isLoading}
                aria-label={`${dayLabel(d)}: ${a ? `${a.logs} registros, ${a.points} puntos` : 'sin registros'}`}
                aria-pressed={sel}
                onClick={() => { haptic(); setDay(d) }}
                className="num"
                style={{ height: 42, borderRadius: 12, background: future ? '#F7F7F7' : HEAT[lvl], color: future ? '#BDBDBD' : HEAT_INK[lvl],
                  fontWeight: 900, fontSize: 14, boxShadow: sel ? '0 0 0 3px var(--ink)' : undefined,
                  transition: 'box-shadow 120ms, background-color 200ms' }}>
                {Number(d.slice(8))}
              </button>
            )
          })}
        </div>
        <div className="row gap-6 t-cap" style={{ justifyContent: 'center', paddingTop: 12 }}>
          Menos {HEAT.map((h) => <span key={h} style={{ width: 18, height: 18, borderRadius: 5, background: h, display: 'inline-block' }} />)} Más
        </div>
      </div>

      {selected && <DayDetail day={selected} />}
    </div>
  )
}

function DayDetail({ day }: { day: string }) {
  const { data, isLoading } = useDayLogs(day)
  const pts = data?.reduce((s, l) => s + l.points, 0) ?? 0
  return (
    <section className="card stack gap-10" style={{ padding: '12px 14px' }} aria-live="polite">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="t-sm">{dayLabel(day)}</span>
        <span className="t-cap num">{data ? `${data.length} · ${fmt(pts)} pts` : ''}</span>
      </div>
      {isLoading && <div className="skeleton" style={{ height: 96 }} />}
      {data?.length === 0 && <p className="t-cap">Nadie registró nada este día.</p>}
      {data?.map((l) => <LogRow key={l.id} log={l} />)}
    </section>
  )
}

// ---------------------------------------------------------------------
// Rango para estadísticas
// ---------------------------------------------------------------------

function useRange() {
  const { today } = useToday()
  const [days, setDays] = useParam('r', '30')
  const n = Number(days) || 30
  return { from: addDays(today, -(n - 1)), to: today, days: n, setDays }
}

function RangeSeg({ days, setDays }: { days: number; setDays: (v: string) => void }) {
  return (
    <div className="seg" role="group" aria-label="Periodo" style={{ background: 'transparent', padding: 0, gap: 8 }}>
      {[7, 30, 90].map((n) => (
        <button key={n} type="button" aria-pressed={days === n} className="num"
          style={{ border: `2px solid ${days === n ? 'var(--prim-d)' : 'var(--line)'}`, minHeight: 38, fontSize: 14 }}
          onClick={() => { haptic(); setDays(String(n)) }}>{n} días</button>
      ))}
    </div>
  )
}

function PeopleLegend({ profiles }: { profiles: Profile[] }) {
  return (
    <div className="row gap-12" style={{ flexWrap: 'wrap' }} aria-label="Leyenda">
      {profiles.map((p) => (
        <span key={p.id} className="row gap-6 t-cap" style={{ color: 'var(--ink)' }}>
          <Avatar name={p.name} color={p.color} size={18} />{p.name}
        </span>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------
// Tareas y personas
// ---------------------------------------------------------------------

function TasksView() {
  const r = useRange()
  const { data, isLoading } = useStats(r.from, r.to)
  const { data: profiles } = useProfiles()
  const pmap = useMemo(() => new Map(profiles?.map((p) => [p.id, p]) ?? []), [profiles])
  const maxPts = Math.max(1, ...(data?.by_person.map((p) => p.points) ?? [0]))

  return (
    <div className="stack gap-12">
      <RangeSeg days={r.days} setDays={r.setDays} />
      {isLoading && !data && <div className="skeleton" style={{ height: 220 }} />}
      {data && data.total_logs === 0 && <p className="t-body mute">No hay registros en estos {r.days} días.</p>}

      {data && data.by_person.length > 0 && <>
        <h2 className="t-label" style={{ paddingTop: 6 }}>Por persona</h2>
        <div className="stack gap-10">
          {data.by_person.map((b) => {
            const p = pmap.get(b.profile_id)
            if (!p) return null
            return (
              <div key={b.profile_id} className="card row gap-12" style={{ padding: '10px 14px' }}>
                <Avatar name={p.name} color={p.color} size={42} />
                <div className="grow">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="t-sm">{p.name}</span>
                    <span className="num" style={{ fontWeight: 900 }}>{fmt(b.points)} pts</span>
                  </div>
                  <div className="progress" style={{ height: 8, margin: '6px 0' }}>
                    <i style={{ transform: `scaleX(${b.points / maxPts})`, background: colorSet(p.color).fill }} />
                  </div>
                  <div className="t-cap">{b.logs} registros{b.top_task ? ` · Más hace: ${b.top_task}` : ''}</div>
                </div>
              </div>
            )
          })}
        </div>
      </>}

      {data && data.by_task.length > 0 && <>
        <h2 className="t-label" style={{ paddingTop: 8 }}>Por tarea: quién la hace</h2>
        {profiles && <PeopleLegend profiles={profiles} />}
        <div className="stack gap-10">
          {data.by_task.map((t) => <TaskSplit key={t.task_id ?? t.name} t={t} pmap={pmap} />)}
        </div>
      </>}
    </div>
  )
}

function TaskSplit({ t, pmap }: { t: { task_id: string | null; name: string; icon: string; logs: number; people: Record<string, number> }; pmap: Map<string, Profile> }) {
  const parts = Object.entries(t.people).map(([id, n]) => ({ p: pmap.get(id), n: Number(n) }))
    .filter((x) => x.p).sort((a, b) => b.n - a.n)
  const top = parts[0]
  const share = top ? top.n / t.logs : 0
  // Señal: una misma persona hace casi siempre esta tarea
  const always = t.logs >= 3 && share >= 0.7
  return (
    <div className="card" style={{ padding: '10px 14px' }}>
      <div className="row gap-10" style={{ marginBottom: 8 }}>
        <TaskTile icon={t.icon} seed={t.task_id ?? t.name} size={34} radius={11} />
        <span className="t-sm grow">{t.name}</span>
        {always && top?.p && <span className="pill gold num">{Math.round(share * 100)}% {top.p.name}</span>}
        <span className="t-cap num">{t.logs} {t.logs === 1 ? 'vez' : 'veces'}</span>
      </div>
      {/* Barra apilada con 2px de separación; cada tramo lleva inicial y número (no depende solo del color) */}
      <div style={{ display: 'flex', alignItems: 'stretch', gap: 2, height: 26, borderRadius: 8, overflow: 'hidden' }}
        role="img" aria-label={parts.map((x) => `${x.p!.name} ${x.n}`).join(', ')}>
        {parts.map(({ p, n }) => {
          const c = colorSet(p!.color)
          const pct = n / t.logs
          return (
            <div key={p!.id} title={`${p!.name}: ${n}`} className="num"
              style={{ flex: `${n} 0 0`, minWidth: 4, background: c.fill, color: c.ink, fontSize: 12, fontWeight: 900,
                display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', whiteSpace: 'nowrap' }}>
              {pct >= 0.14 ? `${p!.name.charAt(0)} ${n}` : ''}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------
// Zonas
// ---------------------------------------------------------------------

function ZonesView() {
  const r = useRange()
  const { data, isLoading } = useStats(r.from, r.to)
  const zones = data?.by_zone ?? []
  const total = zones.reduce((s, z) => s + Number(z.logs), 0)
  const max = Math.max(1, ...zones.map((z) => Number(z.logs)))
  // "Casi nadie": menos del 5% de los registros con zona, o ninguno
  const low = zones.filter((z) => total > 0 && Number(z.logs) / total < 0.05)

  return (
    <div className="stack gap-12">
      <RangeSeg days={r.days} setDays={r.setDays} />
      {isLoading && !data && <div className="skeleton" style={{ height: 220 }} />}
      {data && total === 0 && <p className="t-body mute">Ninguna tarea con zona en estos {r.days} días.</p>}
      {total > 0 && <>
        <h2 className="t-label" style={{ paddingTop: 6 }}>Registros por zona</h2>
        <div className="card stack gap-12" style={{ padding: 14 }}>
          {zones.map((z) => {
            const n = Number(z.logs)
            const isLow = low.includes(z)
            return (
              <div key={z.zone_id} className="row gap-10" aria-label={`${z.name}: ${n} registros`}>
                <span className="t-sm" style={{ width: 82, flex: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{z.name}</span>
                <div className="grow" style={{ height: 22, borderRadius: 8, background: 'var(--line-soft)', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: '100%', transformOrigin: 'left', transform: `scaleX(${Math.max(n / max, n ? 0.03 : 0)})`,
                    background: isLow ? '#FFC800' : 'var(--prim)', borderRadius: 8, transition: 'transform 600ms var(--ease-ios)' }} />
                </div>
                <span className="num" style={{ width: 32, textAlign: 'right', fontWeight: 900 }}>{n}</span>
              </div>
            )
          })}
        </div>
      </>}
      {low.length > 0 && (
        <div className="card row gap-12" style={{ padding: '12px 14px', background: '#FFF8DB', borderColor: 'var(--acc-d)', boxShadow: '0 3px 0 var(--acc-d)' }}>
          <Icon name="home" size={28} color="var(--acc-ink)" stroke={2.6} />
          <div className="grow">
            <div className="t-sm" style={{ color: 'var(--acc-ink)' }}>Casi nadie atiende</div>
            <div className="t-cap" style={{ color: 'var(--acc-ink)' }}>{low.map((z) => z.name).join(', ')}: menos del 5% de los registros en {r.days} días.</div>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------
// Historial
// ---------------------------------------------------------------------

function HistoryView() {
  const [profile, setProfile] = useParam('p')
  const [task, setTask] = useParam('t')
  const [from, setFrom] = useParam('desde')
  const [to, setTo] = useParam('hasta')
  const filters: HistoryFilters = useMemo(() => ({ profile: profile || undefined, task: task || undefined, from: from || undefined, to: to || undefined }), [profile, task, from, to])
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading } = useHistory(filters)
  const { data: profiles } = useProfiles()
  const { data: tasks } = useTasks()
  const { data: zones } = useZones()
  const { tz, today } = useToday()
  const sentinel = useRef<HTMLDivElement>(null)
  const [exporting, setExporting] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  // Carga la página siguiente al acercarse al final (scroll infinito)
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting && hasNextPage && !isFetchingNextPage) void fetchNextPage() }, { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  const rows = data?.pages.flat() ?? []
  const groups: { day: string; items: typeof rows }[] = []
  for (const l of rows) {
    const g = groups[groups.length - 1]
    if (g && g.day === l.logged_on) g.items.push(l); else groups.push({ day: l.logged_on, items: [l] })
  }
  const active = [profile, task, from, to].some(Boolean)

  const exportCsv = async () => {
    if (!profiles || !tasks || !zones) return
    haptic(); setExporting(true); setMsg(null)
    try {
      const all = await fetchAllForExport(filters)
      if (!all.length) { setMsg('No hay registros con estos filtros.'); return }
      const name = `pancakes-historial-${from || all[all.length - 1].logged_on}-a-${to || all[0].logged_on}.csv`
      const r = await shareCsv(buildCsv(all, { profiles, tasks, zones, tz }), name)
      if (r === 'downloaded') setMsg(`${all.length} registros exportados`)
    } catch (e) { setMsg(errMsg(e)) } finally { setExporting(false) }
  }

  return (
    <div className="stack gap-12">
      {/* Filtros con los selectores nativos de iOS */}
      <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
        <FilterSelect label="Persona" value={profile} onChange={setProfile}
          options={[['', 'Todas las personas'], ...(profiles ?? []).map((p) => [p.id, p.name] as [string, string])]} />
        <FilterSelect label="Tarea" value={task} onChange={setTask}
          options={[['', 'Todas las tareas'], ...(tasks ?? []).map((t) => [t.id, t.name] as [string, string])]} />
        <FilterDate label="Desde" value={from} max={to || today} onChange={setFrom} />
        <FilterDate label="Hasta" value={to} min={from} max={today} onChange={setTo} />
        {active && (
          <button type="button" className="btn ghost sm plain" onClick={() => { haptic(); setProfile(null); setTask(null); setFrom(null); setTo(null) }}>
            <Icon name="close" size={16} /> Limpiar
          </button>
        )}
      </div>

      <button type="button" className="btn blue block plain" disabled={exporting || isLoading} onClick={() => void exportCsv()}>
        <Icon name="share" size={20} /> {exporting ? 'Preparando…' : 'Exportar CSV'}
      </button>
      {msg && <p className="t-cap" role="status" style={{ textAlign: 'center' }}>{msg}</p>}

      {isLoading && <div className="skeleton" style={{ height: 240 }} />}
      {!isLoading && rows.length === 0 && <p className="t-body mute" style={{ textAlign: 'center' }}>No hay registros{active ? ' con estos filtros' : ''}.</p>}
      {groups.map((g) => (
        <section key={g.day}>
          <h3 className="t-label" style={{ padding: '6px 0 8px' }}>{dayLabel(g.day)}</h3>
          <div className="card stack gap-8" style={{ padding: '10px 14px' }}>
            {g.items.map((l) => <LogRow key={l.id} log={l} />)}
          </div>
        </section>
      ))}
      <div ref={sentinel} style={{ height: 1 }} />
      {isFetchingNextPage && <div className="skeleton" style={{ height: 80 }} />}
      {!hasNextPage && rows.length > 0 && <p className="t-cap" style={{ textAlign: 'center' }}>Eso es todo</p>}
    </div>
  )
}

const chipStyle: React.CSSProperties = {
  position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 40, padding: '6px 12px',
  borderRadius: 14, border: '2px solid var(--line)', boxShadow: '0 3px 0 var(--line)', background: '#fff', fontSize: 14, fontWeight: 900,
}

function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string | null) => void }) {
  const current = options.find(([v]) => v === value)?.[1] ?? options[0][1]
  const on = !!value
  return (
    <label style={{ ...chipStyle, ...(on ? { background: 'var(--sec)', borderColor: 'var(--sec-d)', boxShadow: '0 3px 0 var(--sec-d)', color: 'var(--sec-ink)' } : {}) }}>
      <span>{current}</span><Icon name="next" size={14} stroke={3} />
      <select aria-label={label} value={value} onChange={(e) => { haptic(); onChange(e.target.value || null) }}
        style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', fontSize: 16 }}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  )
}

function FilterDate({ label, value, min, max, onChange }: { label: string; value: string; min?: string; max?: string; onChange: (v: string | null) => void }) {
  const on = !!value
  return (
    <label style={{ ...chipStyle, ...(on ? { background: 'var(--sec)', borderColor: 'var(--sec-d)', boxShadow: '0 3px 0 var(--sec-d)', color: 'var(--sec-ink)' } : {}) }}>
      <Icon name="cal" size={16} stroke={2.6} />
      <span className="num">{value ? `${label}: ${value.slice(8)}/${value.slice(5, 7)}` : label}</span>
      <input type="date" aria-label={label} value={value} min={min} max={max} onChange={(e) => onChange(e.target.value || null)}
        style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', fontSize: 16 }} />
    </label>
  )
}
