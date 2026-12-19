import type { Pack, PackItem, TaskPack } from './types'
import { dec, effort, taskItems, type Quantities } from './points'

/** Plural simple en español para nombres de ítems ("Plato" → "platos", "Pantalón" → "pantalones"). */
export function plural(name: string, n: number) {
  const w = name.trim().toLowerCase()
  if (n === 1 || /s$/.test(w)) return w
  if (/[aeiouáéó]$/.test(w)) return w + 's'
  if (/z$/.test(w)) return w.slice(0, -1) + 'ces'
  return w.normalize('NFD').replace(/[\u0301]/g, '').normalize('NFC') + 'es'
}

/** Femeninos comunes que no terminan en -a. */
const FEM = new Set(['fuente', 'llave', 'sarten', 'sartén', 'cama', 'mano', 'foto', 'moto', 'leche', 'carne', 'base', 'red', 'pared', 'calle', 'noche', 'flor', 'piel', 'ropa', 'mesa'])

/** Pregunta por defecto de un ítem: "¿Cuántos platos?", "¿Cuántas ollas?". */
export function defaultLabel(name: string) {
  const w = name.trim().toLowerCase()
  if (!w) return ''
  const fem = /as?$/.test(w) && !/(ma|mas|pa|pas|ta|tas)$/.test(w) || /(ción|ciones|dad|dades|umbre|umbres)$/.test(w)
    || FEM.has(w.split(' ')[0].replace(/s$/, ''))
  return `¿${fem ? 'Cuántas' : 'Cuántos'} ${plural(w, 2)}?`
}

/** "12 platos, 2 ollas y 4 vasos" (solo cantidades mayores que 0). */
export function qtyText(items: Pick<PackItem, 'id' | 'name'>[], q: Quantities) {
  const parts = items.filter((it) => (q[it.id] ?? 0) > 0).map((it) => `${q[it.id]} ${plural(it.name, q[it.id])}`)
  if (!parts.length) return 'nada'
  return parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' y ' + parts[parts.length - 1]
}

export const standardOf = (pack: Pack | undefined) => pack?.items.find((it) => it.standard)

/** "0,77 pts por plato". */
export function perStandard(scale: number, pack: Pack | undefined) {
  const std = standardOf(pack)
  return `${dec(scale)} pts por ${std ? plural(std.name, 1) : 'unidad'}`
}

/** Curvaturas que ofrece el editor (la calibración puede dejar valores intermedios). */
export const CURVES = [
  { value: 1, title: 'Cada uno cuenta igual', ex: (n: string) => `10 ${n} = el doble que 5` },
  { value: 0.85, title: 'Muchos de una vez, más fácil', ex: (n: string) => `10 ${n} valen menos que el doble de 5` },
  { value: 1.15, title: 'Mientras más, más cansa', ex: (n: string) => `10 ${n} valen más que el doble de 5` },
]

export function curveName(c: number) {
  if (Math.abs(c - 1) < 0.03) return 'Cada uno igual'
  if (c < 1) return c < 0.8 ? 'Mucho más fácil en cantidad' : 'Algo más fácil en cantidad'
  return c > 1.2 ? 'Mucho más cansa' : 'Algo más cansa'
}

/** Minigráfico de la curva: esfuerzo según cantidad (0 a 10). */
export function curvePath(c: number, w = 44, h = 28) {
  const pts: string[] = []
  const e = Math.pow(c, 4)   // exagerada para que la forma se note en 44 px
  for (let i = 0; i <= 10; i++) {
    const y = Math.pow(i / 10, e)
    pts.push(`${(i / 10 * w).toFixed(1)},${(h - y * h).toFixed(1)}`)
  }
  return 'M' + pts.join(' L')
}

/** Escala que usa la tarea con un pack (con ancla se recalcula como lo hace el servidor). */
export function scaleOf(tp: TaskPack, pack: Pack | undefined) {
  if (tp.anchor && tp.anchor_points) {
    const e = effort(taskItems(tp, pack), tp.anchor)
    if (e > 0) return Math.min(1000, tp.anchor_points / e)
  }
  return Number(tp.scale)
}

/** Ejemplos de registro de una tarea con un pack, para mostrar antes y después de un cambio. */
export function examplesFor(tp: Pick<TaskPack, 'anchor' | 'item_weights' | 'excluded_items'>, pack: Pack): Quantities[] {
  const items = taskItems(tp, pack)
  const out: Quantities[] = []
  if (tp.anchor) out.push(tp.anchor)
  const [a, b] = items
  if (a) out.push({ [a.id]: Math.min(a.max_qty, 10), ...(b ? { [b.id]: Math.min(b.max_qty, 5) } : {}) })
  if (items.length > 2) out.push({ [a.id]: Math.min(a.max_qty, 6), [items[2].id]: Math.min(items[2].max_qty, 20) })
  return out.slice(0, 3)
}
