import { useState } from 'react'
import { useHousehold, useHousePoints, useLeaderboard, useMe, useProfiles, useStreaks, useTasks, useToday, type Period } from '../lib/data'
import { fmt, houseLevel } from '../lib/points'
import { haptic, useEnterClass } from '../lib/native'
import { colorSet } from '../lib/colors'
import { Avatar } from '../components/Avatar'
import { Icon } from '../components/Icon'
import { Mascot } from '../components/Mascot'
import { InstallBanner } from '../components/Status'
import { MeButton } from '../components/ProfileSheets'

export function Ranking() {
  const me = useMe()
  const { data: profiles } = useProfiles()
  const { data: streaks } = useStreaks()
  const { data: house } = useHousehold()
  const { data: tasks } = useTasks()
  const { data: housePts } = useHousePoints()
  const { today } = useToday()
  const [period, setPeriod] = useState<Period>('week')
  const enter = useEnterClass('ranking')
  const { data: board } = useLeaderboard(period)

  const myStreak = streaks?.find((s) => s.profile_id === me?.id)?.current ?? 0
  const featured = house?.featured_on === today ? tasks?.find((t) => t.id === house.featured_task_id) : undefined
  const lvl = houseLevel(housePts ?? 0)

  const rows = (profiles ?? []).map((p) => ({ p, pts: board?.find((b) => b.profile_id === p.id)?.points ?? 0 }))
    .sort((a, b) => b.pts - a.pts || a.p.sort_order - b.p.sort_order)
  const max = Math.max(1, ...rows.map((r) => r.pts))

  return (
    <main className={`screen with-tabs ui stack gap-14 ${enter}`} style={{ gap: 14 }}>
      <header className="row gap-12" style={{ minHeight: 52 }}>
        <MeButton />
        <h1 className="t-md grow">Hola, {me?.name}</h1>
        <div className="card row gap-6 num" style={{ borderRadius: 999, padding: '6px 14px', fontSize: 20, fontWeight: 900 }}
          aria-label={`Racha de ${myStreak} días`}>
          <Icon name="flame" size={22} color="var(--flame)" fill="var(--flame)" stroke={2} />{myStreak}
        </div>
      </header>

      <InstallBanner />

      {featured && (
        <div className="card gold row gap-10" style={{ padding: '8px 14px' }}>
          <Icon name="star" size={24} color="var(--acc-ink)" fill="var(--acc)" stroke={2.2} />
          <div className="t-sm grow">Hoy: {featured.name}</div>
          <span className="pill dark" style={{ fontSize: 15 }}>x{Number(house!.featured_multiplier)}</span>
        </div>
      )}

      <section className="card row gap-12" style={{ padding: '12px 16px 12px 10px' }} aria-label="Puntos de la casa">
        <Mascot layers={lvl.layers} width={96} />
        <div className="grow">
          <div className="t-cap">{house?.name ?? 'Nuestra casa'} · nivel {lvl.level}</div>
          <div className="t-xl num">{fmt(housePts ?? 0)} pts</div>
          <div className="progress" style={{ marginTop: 8 }}><i style={{ transform: `scaleX(${lvl.progress})`, background: 'var(--acc)' }} /></div>
          <div className="t-cap num" style={{ marginTop: 6 }}>Faltan {fmt(lvl.missing)} pts para el nivel {lvl.level + 1}</div>
        </div>
      </section>

      <div className="seg" role="group" aria-label="Periodo">
        {([['week', 'Semana'], ['month', 'Mes'], ['total', 'Total']] as [Period, string][]).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={period === k} onClick={() => { haptic(); setPeriod(k) }}>{l}</button>
        ))}
      </div>

      {!board && (
        <div className="stack gap-10" aria-busy="true" aria-label="Cargando ranking">
          {[0, 1, 2].map((i) => <div key={i} className="card skeleton" style={{ height: 70, border: 0, boxShadow: 'none' }} />)}
        </div>
      )}
      {board && <ol className="stack gap-10" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {rows.map(({ p, pts }, i) => (
          <li key={p.id} className="card row gap-12 rise-in" style={{ padding: '10px 16px', ['--i' as string]: i,
            borderColor: p.id === me?.id ? 'var(--sec)' : undefined, boxShadow: p.id === me?.id ? '0 3px 0 var(--sec)' : undefined }}>
            <span className="num" style={{ width: 26, textAlign: 'center', fontWeight: 900, fontSize: 20, color: i ? 'var(--mute)' : 'var(--ink)' }}>{i + 1}</span>
            <Avatar name={p.name} color={p.color} size={46} />
            <div className="grow">
              <div className="t-md">{p.name}</div>
              <div className="progress" style={{ height: 10, marginTop: 6 }}>
                <i style={{ transform: `scaleX(${(pts / max)})`, background: colorSet(p.color).fill }} />
              </div>
            </div>
            <span className="num" style={{ fontSize: 22, fontWeight: 900 }}>{fmt(pts)}</span>
          </li>
        ))}
      </ol>}
      {board && rows.every((r) => r.pts === 0) && (
        <p className="t-body mute" style={{ textAlign: 'center' }}>
          {period === 'week' ? 'Esta semana aún no hay registros.' : 'Aún no hay registros.'} Toca Registrar cuando hagas algo.
        </p>
      )}
    </main>
  )
}
