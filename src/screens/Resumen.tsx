import { useState } from 'react'
import { useProfiles, useToday, useWeeklySummary } from '../lib/data'
import { addDays, dayLetter, dayLabel, shortDate, weekStart } from '../lib/dates'
import { fmt } from '../lib/points'
import { haptic, useGo } from '../lib/native'
import { TopBar } from '../components/TopBar'
import { Avatar } from '../components/Avatar'
import { Icon, TaskTile } from '../components/Icon'

export function Resumen() {
  const { today } = useToday()
  const [prev, setPrev] = useState(false)
  const from = addDays(weekStart(today), prev ? -7 : 0)
  const { data: s, isLoading } = useWeeklySummary(from)
  const { data: profiles } = useProfiles()
  const go = useGo()
  const pmap = new Map(profiles?.map((p) => [p.id, p]) ?? [])
  const top = s?.people[0]
  const topP = top ? pmap.get(top.profile_id) : undefined

  // Días: el más fuerte y el más flojo entre los que ya pasaron
  const past = s?.days.filter((d) => d.day <= today) ?? []
  const maxPts = Math.max(1, ...past.map((d) => Number(d.points)))
  const strong = past.length ? past.reduce((a, b) => Number(b.points) > Number(a.points) ? b : a) : undefined
  const weak = past.length > 1 ? past.reduce((a, b) => Number(b.points) < Number(a.points) ? b : a) : undefined

  return (
    <main className="screen with-cta ui">
      <TopBar title="Resumen semanal" />
      <p className="t-cap num" style={{ paddingLeft: 58 }}>{shortDate(from)} a {shortDate(addDays(from, 6))}</p>
      <div className="seg" role="group" aria-label="Semana" style={{ marginTop: 12 }}>
        <button type="button" aria-pressed={!prev} onClick={() => { haptic(); setPrev(false) }}>Esta semana</button>
        <button type="button" aria-pressed={prev} onClick={() => { haptic(); setPrev(true) }}>Semana pasada</button>
      </div>

      {isLoading && <div className="skeleton" style={{ height: 320, marginTop: 14 }} />}
      {s && Number(s.total_logs) === 0 && <p className="t-body mute" style={{ paddingTop: 24, textAlign: 'center' }}>Sin registros esta semana.</p>}

      {s && Number(s.total_logs) > 0 && <div className="stack gap-12" style={{ paddingTop: 14 }}>
        {topP && (
          <section className="card row gap-16" style={{ padding: 14 }}>
            <Avatar name={topP.name} color={topP.color} size={72} />
            <div className="grow">
              <div className="t-cap">Persona destacada</div>
              <div className="t-xl">{topP.name}</div>
              <div className="t-sm num">{fmt(Number(top!.points))} pts · {top!.logs} registros</div>
            </div>
            <Icon name="trophy" size={38} color="var(--acc-d)" stroke={2.4} />
          </section>
        )}

        <div className="grid2">
          {[['Más hecha', s.most_task], ['Menos hecha', s.least_task]].map(([label, t]) => {
            const task = t as typeof s.most_task
            return (
              <section key={label as string} className="card stack gap-8" style={{ padding: 14 }}>
                <div className="t-cap">{label as string}</div>
                {task && <>
                  <TaskTile icon={task.icon} seed={task.task_id} size={42} radius={13} />
                  <div className="t-sm">{task.name}</div>
                  <div className="t-cap num">{Number(task.logs) === 0 ? 'Nadie la hizo' : `${task.logs} ${Number(task.logs) === 1 ? 'vez' : 'veces'}`}</div>
                </>}
              </section>
            )
          })}
        </div>

        <section className="card" style={{ padding: 14 }}>
          <div className="t-sm" style={{ marginBottom: 10 }}>Puntos por día</div>
          <div className="row" style={{ alignItems: 'flex-end', gap: 8, height: 130 }} role="img"
            aria-label={s.days.map((d) => `${dayLabel(d.day, false)}: ${d.points} puntos`).join(', ')}>
            {s.days.map((d) => {
              const pts = Number(d.points)
              const future = d.day > today
              const isStrong = d === strong && pts > 0
              const isWeak = d === weak
              return (
                <div key={d.day} className="stack center gap-6" style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}>
                  <span className="num t-cap" style={{ fontSize: 12, color: 'var(--ink)' }}>{future ? '' : pts}</span>
                  <div style={{ width: '100%', height: `${future ? 0 : Math.max(4, (pts / maxPts) * 92)}px`, borderRadius: '8px 8px 4px 4px',
                    background: isStrong ? 'var(--prim)' : isWeak ? '#E0E0E0' : '#B9EA8A' }} />
                  <span className="t-cap" style={{ fontWeight: 900, color: future ? '#BDBDBD' : 'var(--ink)' }}>{dayLetter(d.day)}</span>
                </div>
              )
            })}
          </div>
          <div className="row gap-16 t-cap" style={{ marginTop: 12, flexWrap: 'wrap' }}>
            {strong && Number(strong.points) > 0 && <span>Día fuerte: {dayLabel(strong.day, false)}</span>}
            {weak && weak !== strong && <span>Día flojo: {dayLabel(weak.day, false)}</span>}
          </div>
        </section>

        <section className="card stack gap-10" style={{ padding: 14 }}>
          <div className="t-sm">Toda la casa</div>
          {s.people.map((p) => {
            const pr = pmap.get(p.profile_id)
            if (!pr) return null
            return (
              <div key={p.profile_id} className="row gap-10">
                <Avatar name={pr.name} color={pr.color} size={32} />
                <span className="t-sm grow">{pr.name}</span>
                <span className="t-cap num">{p.logs} reg.</span>
                <span className="num" style={{ fontWeight: 900, width: 56, textAlign: 'right' }}>{fmt(Number(p.points))}</span>
              </div>
            )
          })}
          <div className="t-cap num" style={{ textAlign: 'right' }}>Total: {fmt(Number(s.total_points))} pts en {s.total_logs} registros</div>
        </section>
      </div>}

      <div className="cta-dock">
        <button type="button" className="btn block lg" onClick={() => { haptic(); go(`/app/mapa?v=historial&desde=${from}&hasta=${addDays(from, 6) > today ? today : addDays(from, 6)}`) }}>
          Ver historial
        </button>
      </div>
    </main>
  )
}
