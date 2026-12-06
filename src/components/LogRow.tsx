import { useProfiles, useZones, useToday } from '../lib/data'
import { timeIn } from '../lib/dates'
import type { Log } from '../lib/types'
import { Avatar } from './Avatar'
import { TaskTile } from './Icon'

/** Fila compacta de un registro (detalle del día, historial). */
export function LogRow({ log, showTime = true }: { log: Log; showTime?: boolean }) {
  const { data: profiles } = useProfiles()
  const { data: zones } = useZones()
  const { tz } = useToday()
  const who = profiles?.find((p) => p.id === log.profile_id)
  const zone = zones?.find((z) => z.id === log.zone_id)
  return (
    <div className="row gap-10" style={{ minHeight: 48, contentVisibility: 'auto', containIntrinsicSize: '0 48px' } as React.CSSProperties}>
      <div style={{ position: 'relative', flex: 'none' }}>
        <TaskTile icon={log.task_icon} seed={log.task_id ?? log.task_name} size={38} radius={12} />
        {who && <div style={{ position: 'absolute', right: -6, bottom: -6 }}><Avatar name={who.name} color={who.color} size={22} /></div>}
      </div>
      <div className="grow" style={{ paddingLeft: 4 }}>
        <div className="t-sm" style={{ fontSize: 16 }}>{log.task_name}</div>
        <div className="t-cap">{[who?.name ?? 'Alguien', zone?.name, showTime ? timeIn(log.created_at, tz) : null].filter(Boolean).join(' · ')}</div>
      </div>
      {log.featured && <span className="pill gold" style={{ fontSize: 11 }}>x2</span>}
      <span className="num" style={{ fontWeight: 900, fontSize: 18 }}>+{log.points}</span>
    </div>
  )
}
