import type { Log, Profile, Task, Zone } from './types'
import { timeIn } from './dates'

/**
 * CSV para Excel en español (Chile): separador ";" y BOM UTF-8 para que
 * Excel reconozca tildes y ñ al abrirlo con doble clic.
 */
export function buildCsv(rows: Log[], ctx: { profiles: Profile[]; tasks: Task[]; zones: Zone[]; tz: string }): string {
  const name = new Map(ctx.profiles.map((p) => [p.id, p.name]))
  const zone = new Map(ctx.zones.map((z) => [z.id, z.name]))
  const field = new Map(ctx.tasks.flatMap((t) => t.task_fields.map((f) => [f.id, f] as const)))
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v)
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = ['Fecha', 'Hora', 'Persona', 'Tarea', 'Zona', 'Puntos', 'Destacada', 'Respuestas', 'Nota']
  const lines = rows.map((l) => {
    const answers = Object.entries(l.answers ?? {})
      .map(([fid, v]) => {
        const f = field.get(fid)
        if (!f || f.kind === 'zone') return null
        return `${f.label} ${v === true ? 'Sí' : v === false ? 'No' : v}`
      }).filter(Boolean).join(' | ')
    return [l.logged_on, timeIn(l.created_at, ctx.tz), name.get(l.profile_id) ?? '', l.task_name,
      l.zone_id ? zone.get(l.zone_id) ?? '' : '', l.points, l.featured ? 'Sí' : 'No', answers, l.note ?? ''].map(esc).join(';')
  })
  return '﻿' + [head.join(';'), ...lines].join('\r\n')
}

/** Abre la hoja de compartir de iOS con el archivo; si no se puede, lo descarga. */
export async function shareCsv(csv: string, filename: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([csv], filename, { type: 'text/csv' })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (nav.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return 'shared' }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled' }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url; a.download = filename
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return 'downloaded'
}
