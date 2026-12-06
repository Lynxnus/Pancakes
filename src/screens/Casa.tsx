import { MeButton } from '../components/ProfileSheets'
import { useFeed, useMe, useProfiles, useToggleReaction, useZones } from '../lib/data'
import { ago } from '../lib/dates'
import { haptic, useEnterClass, useGo } from '../lib/native'
import type { FeedLog, ReactionKind } from '../lib/types'
import { Avatar } from '../components/Avatar'
import { Icon } from '../components/Icon'

const KINDS: { kind: ReactionKind; icon: string; label: string }[] = [
  { kind: 'heart', icon: 'heart', label: 'Gracias' },
  { kind: 'star', icon: 'star', label: 'Estrella' },
  { kind: 'flame', icon: 'flame', label: 'Fuego' },
]

export function Casa() {
  const { data: feed, isLoading } = useFeed()
  const enter = useEnterClass('casa')
  const go = useGo()

  return (
    <main className={`screen with-tabs ui ${enter}`} style={{ paddingTop: 0 }}>
      <div className="large-title row gap-12"><h1 className="grow">Casa</h1><MeButton size={40} /></div>
      <button type="button" className="card tap row gap-12" style={{ padding: '10px 14px', margin: '4px 0 16px' }}
        onClick={() => { haptic(); go('/resumen') }}>
        <div style={{ width: 44, height: 44, borderRadius: 14, background: 'var(--acc)', boxShadow: '0 3px 0 var(--acc-d)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
          <Icon name="trophy" size={24} color="var(--acc-ink)" stroke={2.6} />
        </div>
        <div className="grow">
          <div className="t-sm">Resumen de la semana</div>
          <div className="t-cap">Quién destacó y qué días se ayudó más</div>
        </div>
        <Icon name="next" size={22} />
      </button>
      <p className="t-label" style={{ marginBottom: 10 }}>Actividad reciente</p>
      <div className="stack gap-10">
        {isLoading && !feed && [0, 1, 2].map((i) => <div key={i} className="card skeleton" style={{ height: 104, border: 0, boxShadow: 'none' }} />)}
        {feed?.map((l, i) => <FeedItem key={l.id} log={l} i={i} />)}
      </div>
      {!isLoading && feed?.length === 0 && (
        <p className="t-body mute" style={{ textAlign: 'center', paddingTop: 24 }}>Aquí aparecerá lo que cada quien registre.</p>
      )}
    </main>
  )
}

function FeedItem({ log, i }: { log: FeedLog; i: number }) {
  const me = useMe()
  const { data: profiles } = useProfiles()
  const { data: zones } = useZones()
  const toggle = useToggleReaction()
  const who = profiles?.find((p) => p.id === log.profile_id)
  const zone = zones?.find((z) => z.id === log.zone_id)
  const mine = log.profile_id === me?.id

  return (
    <article className="card rise-in" style={{ padding: '12px 14px', ['--i' as string]: Math.min(i, 8) }}>
      <div className="row gap-12">
        {who && <Avatar name={who.name} color={who.color} size={44} />}
        <div className="grow">
          <div className="t-sm">{who?.name ?? 'Alguien'} · {log.task_name}</div>
          <div className="t-cap">{[zone?.name, ago(log.created_at)].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="stack gap-6" style={{ alignItems: 'flex-end' }}>
          <span className="num" style={{ fontSize: 22, fontWeight: 900 }}>+{log.points}</span>
          {log.featured && <span className="pill gold" style={{ fontSize: 12 }}>destacada</span>}
        </div>
      </div>
      {log.note && <p className="t-body selectable" style={{ marginTop: 8 }}>{log.note}</p>}
      <div className="row gap-8" style={{ marginTop: 10 }}>
        {KINDS.map(({ kind, icon, label }) => {
          const count = log.reactions.filter((r) => r.kind === kind).length
          const on = log.reactions.some((r) => r.kind === kind && r.profile_id === me?.id)
          if (mine && count === 0) return null
          return (
            <button key={kind} type="button" disabled={mine} aria-pressed={on} aria-label={`${label}: ${count}`}
              className="row gap-6 num" onClick={() => { haptic(); toggle.mutate({ logId: log.id, kind, on: !on }) }}
              style={{ minHeight: 36, padding: '4px 12px', borderRadius: 999, fontWeight: 900, fontSize: 15,
                background: on ? 'var(--sec)' : '#fff', color: on ? 'var(--sec-ink)' : 'var(--ink)',
                border: `2px solid ${on ? 'var(--sec-d)' : 'var(--line)'}`, boxShadow: `0 3px 0 ${on ? 'var(--sec-d)' : 'var(--line)'}`,
                transition: 'transform 80ms ease-out', opacity: mine ? .85 : 1 }}>
              <Icon name={icon} size={18} stroke={2.6} fill={on ? 'currentColor' : 'none'} />
              {count > 0 && count}
            </button>
          )
        })}
      </div>
    </article>
  )
}
