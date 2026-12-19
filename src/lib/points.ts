import type { Household, Pack, PackItem, Profile, Task, TaskPack } from './types'

export type Answers = Record<string, string | boolean>
export type Quantities = Record<string, number>

/** Extras fijos de las respuestas Sí/No y de opciones (no se multiplican por la escala). */
export function extraPoints(task: Task, answers: Answers = {}) {
  let extra = 0
  for (const f of task.task_fields) {
    const a = answers[f.id]
    if (f.kind === 'yesno' && a === true) extra += f.yes_points ?? 0
    if (f.kind === 'choice') extra += f.options?.find((o) => o.id === a)?.points ?? 0
  }
  return extra
}

/** Ítems que una tarea cuenta de un pack (vigentes y no excluidos), con el peso que usa esa tarea. */
export function taskItems(tp: Pick<TaskPack, 'item_weights' | 'excluded_items'>, pack: Pack | undefined) {
  if (!pack) return []
  return pack.items.filter((it) => !it.archived && !(tp.excluded_items ?? []).includes(it.id))
    .map((it) => ({ ...it, weight: Number(tp.item_weights?.[it.id] ?? it.weight), curve: Number(it.curve) }))
}

/** Cantidad válida: entero entre 0 y el máximo del ítem (igual que el servidor). */
export const clampQty = (q: unknown, it: Pick<PackItem, 'max_qty'>) =>
  Math.min(Math.max(Math.floor(Number(q) || 0), 0), it.max_qty)

/** Esfuerzo en "unidades del estándar": Σ peso × cantidad^curvatura (misma fórmula que pack_effort). */
export function effort(items: { id: string; weight: number; curve: number; max_qty: number }[], q: Quantities) {
  let s = 0
  for (const it of items) {
    const n = clampQty(q[it.id], it)
    if (n > 0) s += it.weight * Math.pow(n, it.curve)
  }
  return s
}

/** Escala desde un ejemplo: puntos del ejemplo / esfuerzo del ejemplo (igual que save_task). */
export function scaleFromAnchor(items: Parameters<typeof effort>[0], anchor: Quantities, points: number) {
  const e = effort(items, anchor)
  return e > 0 ? Math.min(1000, points / e) : 0
}

/** Postgres pasa double a numeric con 15 cifras antes de redondear: se replica para coincidir siempre. */
export const pgRound = (x: number) => Math.round(Number(x.toPrecision(15)))

export interface Breakdown {
  raw: number; extra: number; packs: number; perPack: { pack_id: string; points: number }[]
  hasPacks: boolean; anyQty: boolean; empty: boolean
}

/** Valor antes de destacada y multiplicador: base + Σ escala × esfuerzo + extras (mínimo 1). */
export function breakdown(task: Task, packs: Pack[] | undefined, answers: Answers = {}, q: Quantities = {}): Breakdown {
  const extra = extraPoints(task, answers)
  const perPack: Breakdown['perPack'] = []
  let total = 0
  let anyQty = false
  for (const tp of task.task_packs ?? []) {
    const items = taskItems(tp, packs?.find((p) => p.id === tp.pack_id))
    if (items.some((it) => clampQty(q[it.id], it) > 0)) anyQty = true
    const v = Number(tp.scale) * effort(items, q)
    perPack.push({ pack_id: tp.pack_id, points: v })
    total += v
  }
  const hasPacks = (task.task_packs ?? []).length > 0
  return {
    raw: Math.max(1, task.points + total + extra), extra, packs: total, perPack, hasPacks, anyQty,
    empty: hasPacks && !anyQty && task.points === 0 && extra === 0,
  }
}

/** Base guardada (sin multiplicadores), solo respuestas. Se mantiene por compatibilidad. */
export function basePoints(task: Task, answers: Answers = {}) {
  return Math.max(1, task.points + extraPoints(task, answers))
}

/** Puntos que dará el servidor (misma fórmula que insert_log_core). */
export function predictPoints(task: Task, profile: Profile | undefined, house: Household | undefined, today: string,
  answers?: Answers, quantities?: Quantities, packs?: Pack[]) {
  const featured = !!house && house.featured_task_id === task.id && house.featured_on === today
  const fm = featured ? Number(house!.featured_multiplier) : 1
  const pm = profile ? Number(profile.points_multiplier) : 1
  const b = breakdown(task, packs, answers, quantities)
  return {
    points: Math.max(1, pgRound(b.raw * fm * pm)), base: Math.max(1, pgRound(b.raw)),
    featured, multiplier: fm * pm, breakdown: b,
  }
}

/** Rango posible (sin multiplicadores): mínimo y máximo de la base según respuestas y cantidades. */
export function pointsRange(task: Task, packs: Pack[] | undefined) {
  let lo = task.points, hi = task.points
  for (const f of task.task_fields) {
    const vals = f.kind === 'yesno' ? [0, f.yes_points ?? 0] : f.kind === 'choice' ? (f.options ?? []).map((o) => o.points) : []
    if (vals.length) { lo += Math.min(...vals); hi += Math.max(...vals) }
  }
  for (const tp of task.task_packs ?? []) {
    const items = taskItems(tp, packs?.find((p) => p.id === tp.pack_id))
    hi += Number(tp.scale) * effort(items, Object.fromEntries(items.map((it) => [it.id, it.max_qty])))
  }
  return { min: Math.max(1, pgRound(lo)), max: Math.max(1, pgRound(hi)) }
}

/** "+5", "−2" o "" para mostrar junto a una respuesta. */
export const signed = (n: number) => n > 0 ? `+${n}` : n < 0 ? `−${-n}` : ''

/** Número con coma decimal y hasta 2 decimales ("2,5", "0,77"). */
export const dec = (n: number, d = 2) => new Intl.NumberFormat('es-CL', { maximumFractionDigits: d }).format(n)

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
