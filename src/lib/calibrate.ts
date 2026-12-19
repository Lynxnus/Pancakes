// Calibración por comparación (v1.9). Todo se calcula en el teléfono.
//
// Modelo: esfuerzo de q unidades del ítem i = w_i · q^c_i (el estándar tiene w = 1).
// En logaritmos es lineal: ln w_i + c_i · ln q. Cada comparación "cuestan lo mismo"
// da una ecuación; las respuestas "A cuesta más / B cuesta más" acotan, por bisección,
// la cantidad que las iguala. Al final se ajustan todos los ln w y c por mínimos
// cuadrados, con una atracción débil hacia los valores actuales para los ítems con
// pocas respuestas. Una respuesta que el ajuste no explica (residuo grande) se marca
// como contradicción.

export interface CalItem { id: string; name: string; standard: boolean; weight: number; curve: number; max_qty: number }

/** Comparación de un ítem contra el estándar: q del ítem frente a una cantidad del estándar. */
interface Cross { kind: 'cross'; item: string; qa: number; lo: number; hi: number; asked: number[]; answers: number; done: boolean }
/** Misma cosa: N de una vez frente a 2 veces m (mide la curvatura). */
interface Self { kind: 'self'; item: string; m: number; lo: number; hi: number; asked: number[]; answers: number; done: boolean }
export type Probe = Cross | Self

export interface Pair {
  probe: number
  /** Lado A y lado B tal como se muestran. */
  a: { item: string; q: number; times?: number }
  b: { item: string; q: number; times?: number }
}

export type Answer = 'a' | 'b' | 'eq'

const C_MIN = 0.6, C_MAX = 1.6

export function makeProbes(items: CalItem[]): Probe[] {
  const std = items.find((i) => i.standard) ?? items[0]
  const out: Probe[] = []
  for (const it of items) {
    // Curvatura: hace falta que N (hasta m · 2^(1/0,6)) quepa en el máximo.
    const m = Math.floor(it.max_qty / Math.pow(2, 1 / C_MIN))
    if (m >= 2) out.push({ kind: 'self', item: it.id, m, lo: C_MIN, hi: C_MAX, asked: [], answers: 0, done: false })
    if (it.id === std.id) continue
    // Dos niveles; el menor se sube hasta que equivalga a unas 4 unidades del estándar,
    // para que las cantidades enteras no queden demasiado gruesas.
    let low = Math.max(1, Math.round(it.max_qty * 0.2))
    while (low < it.max_qty && equivStd(it, std, low) < 4) low++
    const high = Math.max(low, Math.round(it.max_qty * 0.6))
    const levels = [...new Set([low, high])]
    for (const qa of levels) {
      const guess = equivStd(it, std, qa)
      out.push({ kind: 'cross', item: it.id, qa, lo: Math.max(0.5, guess / 4), hi: Math.max(2, guess * 4), asked: [], answers: 0, done: false })
    }
  }
  return out
}

/** Cantidad del estándar que cuesta lo mismo que qa del ítem, con los valores actuales. */
function equivStd(it: CalItem, std: CalItem, qa: number) {
  return Math.exp((Math.log(it.weight) + it.curve * Math.log(qa)) / std.curve)
}

const gm = (a: number, b: number) => Math.sqrt(a * b)

/** Siguiente pareja: la sonda con menos respuestas que no esté terminada. */
export function nextPair(probes: Probe[], items: CalItem[], turn: number): Pair | null {
  const open = probes.map((p, i) => ({ p, i })).filter(({ p }) => !p.done)
  if (!open.length) return null
  const min = Math.min(...open.map(({ p }) => p.answers))
  const cands = open.filter(({ p }) => p.answers === min)
  const { p, i } = cands[turn % cands.length]
  const std = items.find((x) => x.standard) ?? items[0]
  if (p.kind === 'cross') {
    const qb = Math.max(1, Math.round(gm(p.lo, p.hi)))
    return { probe: i, a: { item: p.item, q: p.qa }, b: { item: std.id, q: qb } }
  }
  const n = selfN(p)
  return { probe: i, a: { item: p.item, q: n }, b: { item: p.item, q: p.m, times: 2 } }
}

const selfN = (p: Self) => Math.max(p.m + 1, Math.round(p.m * Math.pow(2, 1 / gm(p.lo, p.hi))))
/** Curvatura con la que N de una vez cuesta lo mismo que 2 veces m. */
const cAt = (n: number, m: number) => Math.LN2 / Math.log(n / m)

/** Aplica una respuesta y devuelve las sondas nuevas (no muta). */
export function answer(probes: Probe[], pair: Pair, ans: Answer): Probe[] {
  return probes.map((p, i) => {
    if (i !== pair.probe) return p
    const next = { ...p, asked: [...p.asked], answers: p.answers + 1 }
    if (p.kind === 'cross') {
      const qb = pair.b.q
      next.asked.push(qb)
      if (ans === 'eq') { next.lo = qb; next.hi = qb; next.done = true }
      else if (ans === 'a') next.lo = Math.max(p.lo, qb)          // A cuesta más: hace falta más del estándar
      else next.hi = Math.min(p.hi, qb)
      // Si se contradice con una respuesta anterior, se abre el intervalo alrededor y se sigue.
      if (next.lo > next.hi) { const t = next.lo; next.lo = next.hi; next.hi = t }
      const q = Math.max(1, Math.round(gm(next.lo, next.hi)))
      if (next.hi - next.lo < 1.01 || next.hi / next.lo < 1.12 || next.asked.includes(q) || next.answers >= 5) next.done = true
    } else {
      const n = pair.a.q
      const ct = cAt(n, p.m)
      next.asked.push(n)
      if (ans === 'eq') { next.lo = ct; next.hi = ct; next.done = true }
      else if (ans === 'a') next.lo = Math.max(p.lo, Math.min(C_MAX, ct))   // de una vez cansa más: c mayor
      else next.hi = Math.min(p.hi, Math.max(C_MIN, ct))
      if (next.lo > next.hi) { const t = next.lo; next.lo = next.hi; next.hi = t }
      const nn = selfN(next as Self)
      if (next.hi / next.lo < 1.06 || next.asked.includes(nn) || next.answers >= 4) next.done = true
    }
    return next
  })
}

export interface Fit {
  items: Record<string, { weight: number; curve: number; answers: number }>
  /** Ítems con respuestas que el ajuste no explica bien. */
  contradictions: string[]
}

/** Ajuste por mínimos cuadrados de ln w y c con todas las respuestas. */
export function fit(probes: Probe[], items: CalItem[]): Fit {
  const std = items.find((x) => x.standard) ?? items[0]
  // Incógnitas: ln w de cada ítem no estándar, c de cada ítem
  const idx = new Map<string, number>()
  let n = 0
  for (const it of items) if (it.id !== std.id) idx.set('w' + it.id, n++)
  for (const it of items) idx.set('c' + it.id, n++)
  const rows: { a: number[]; b: number; w: number; item: string }[] = []
  const row = () => new Array(n).fill(0)
  const answered = new Map<string, number>()
  for (const p of probes) {
    if (!p.answers) continue
    answered.set(p.item, (answered.get(p.item) ?? 0) + p.answers)
    const w = Math.min(4, p.answers) * (p.done ? 1.5 : 1)
    if (p.kind === 'cross') {
      // ln w_i + c_i ln qa − c_std ln qb = 0
      const a = row()
      a[idx.get('w' + p.item)!] = 1
      a[idx.get('c' + p.item)!] += Math.log(p.qa)
      a[idx.get('c' + std.id)!] -= Math.log(gm(p.lo, p.hi))
      rows.push({ a, b: 0, w, item: p.item })
    } else {
      const a = row()
      a[idx.get('c' + p.item)!] = 1
      rows.push({ a, b: gm(p.lo, p.hi), w, item: p.item })
    }
  }
  // Atracción débil hacia los valores actuales
  for (const it of items) {
    const k = answered.get(it.id) ? 0.05 : 1
    if (it.id !== std.id) { const a = row(); a[idx.get('w' + it.id)!] = 1; rows.push({ a, b: Math.log(it.weight), w: k, item: '' }) }
    const a = row(); a[idx.get('c' + it.id)!] = 1; rows.push({ a, b: it.curve, w: k * 2, item: '' })
  }
  const u = solve(rows, n)
  const out: Fit['items'] = {}
  for (const it of items) {
    const w = it.id === std.id ? 1 : Math.exp(u[idx.get('w' + it.id)!])
    const c = u[idx.get('c' + it.id)!]
    out[it.id] = {
      weight: Math.min(1000, Math.max(0.01, w)),
      curve: Math.min(2, Math.max(0.5, c)),
      answers: answered.get(it.id) ?? 0,
    }
  }
  const bad = new Set<string>()
  for (const r of rows) {
    if (!r.item) continue
    const res = r.a.reduce((s, x, i) => s + x * u[i], 0) - r.b
    if (Math.abs(res) > Math.log(1.5)) bad.add(r.item)
  }
  return { items: out, contradictions: [...bad] }
}

/** Ecuaciones normales con eliminación de Gauss (sistemas pequeños). */
function solve(rows: { a: number[]; b: number; w: number }[], n: number): number[] {
  const M = Array.from({ length: n }, () => new Array(n + 1).fill(0))
  for (const { a, b, w } of rows) {
    for (let i = 0; i < n; i++) {
      if (!a[i]) continue
      for (let j = 0; j < n; j++) M[i][j] += w * a[i] * a[j]
      M[i][n] += w * a[i] * b
    }
  }
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    ;[M[c], M[p]] = [M[p], M[c]]
    const d = M[c][c] || 1e-12
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r][c] / d
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  return M.map((r, i) => r[n] / (r[i] || 1e-12))
}

/** Estado por ítem para la barra de progreso. */
export function progress(probes: Probe[], items: CalItem[]) {
  return items.map((it) => {
    const ps = probes.filter((p) => p.item === it.id)
    const done = ps.length > 0 && ps.every((p) => p.done)
    const some = ps.some((p) => p.answers > 0)
    return { id: it.id, name: it.name, state: done ? 'done' as const : some ? 'half' as const : 'none' as const }
  })
}
