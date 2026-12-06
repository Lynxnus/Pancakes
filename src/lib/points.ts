import type { Household, Profile, Task } from './types'

/** Puntos que dará el servidor (misma fórmula que register_log). */
export function predictPoints(task: Task, profile: Profile | undefined, house: Household | undefined, today: string) {
  const featured = !!house && house.featured_task_id === task.id && house.featured_on === today
  const fm = featured ? Number(house!.featured_multiplier) : 1
  const pm = profile ? Number(profile.points_multiplier) : 1
  return { points: Math.max(1, Math.round(task.points * fm * pm)), featured, multiplier: fm * pm }
}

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
