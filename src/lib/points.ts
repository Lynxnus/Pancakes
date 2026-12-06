import type { Household, Profile, Task } from './types'

/** Base de la tarea más los extras de las respuestas (misma regla que register_log). */
export function basePoints(task: Task, answers: Record<string, string | boolean> = {}) {
  let base = task.points
  for (const f of task.task_fields) {
    const a = answers[f.id]
    if (f.kind === 'yesno' && a === true) base += f.yes_points ?? 0
    if (f.kind === 'choice') base += f.options?.find((o) => o.id === a)?.points ?? 0
  }
  return Math.max(1, base)
}

/** Puntos que dará el servidor (misma fórmula que register_log). */
export function predictPoints(task: Task, profile: Profile | undefined, house: Household | undefined, today: string,
  answers?: Record<string, string | boolean>) {
  const featured = !!house && house.featured_task_id === task.id && house.featured_on === today
  const fm = featured ? Number(house!.featured_multiplier) : 1
  const pm = profile ? Number(profile.points_multiplier) : 1
  const base = basePoints(task, answers)
  return { points: Math.max(1, Math.round(base * fm * pm)), base, featured, multiplier: fm * pm }
}

/** "+5", "−2" o "" para mostrar junto a una respuesta. */
export const signed = (n: number) => n > 0 ? `+${n}` : n < 0 ? `−${-n}` : ''

/** Nivel de la mascota: el nivel L se alcanza con 50·L·(L+1) puntos de la casa. */
export function houseLevel(points: number) {
  let level = 0
  while (50 * (level + 1) * (level + 2) <= points) level++
  const cur = 50 * level * (level + 1)
  const next = 50 * (level + 1) * (level + 2)
  return {
    level: level + 1,
    layers: Math.min(2 + level, 10),
    progress: (points - cur) / (next - cur),
    missing: next - points,
  }
}

export const fmt = (n: number) => new Intl.NumberFormat('es-CL').format(n)
