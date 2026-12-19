import { useEffect, useMemo, useRef, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query'
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { useSession } from './session'
import { onResume } from './native'
import { addDays, monthStart, todayIn, weekStart } from './dates'
import type {
  Badge, FeedLog, Household, LeaderRow, Log, Pack, PointsRow, Profile, Reaction, ReactionKind, Redemption, Reward, StreakRow, Task, Zone,
} from './types'

async function q<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await p
  if (error) throw error
  return data as T
}

const num = <T extends object>(rows: T[], keys: (keyof T)[]) =>
  rows.map((r) => { const o = { ...r }; for (const k of keys) (o[k] as unknown) = Number(r[k]); return o })

/**
 * Versión de la FORMA de los datos guardados en el teléfono. Subirla solo cuando cambie la
 * estructura de alguna consulta (columnas, tipos, claves). Si no cambia, las actualizaciones
 * de la app conservan la caché y la app abre al instante con los últimos datos.
 */
export const CACHE_VERSION = 'datos-1'

const FEED_COLS = 'id, profile_id, task_id, task_name, task_icon, base_points, multiplier, points, featured, zone_id, note, logged_on, created_at, reactions(*)'
const FEED_MAX = 40

export interface MyStats {
  counts: Record<string, number>
  last_answers: Record<string, string | boolean>
  days: string[]
}

// ---------------------------------------------------------------------
// Fechas de la casa
// ---------------------------------------------------------------------

export function ranges(today: string) {
  const weekFrom = weekStart(today)
  return { weekFrom, weekTo: addDays(weekFrom, 6), monthFrom: monthStart(today), monthTo: today }
}

/** Zona horaria y "hoy" de la casa. Se recalcula cada minuto y al volver a la app. */
export function useToday() {
  const { data: house } = useHousehold()
  const tz = house?.timezone ?? 'America/Santiago'
  const [, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60_000)
    const off = onResume(() => setTick((n) => n + 1))
    return () => { clearInterval(t); off() }
  }, [])
  const today = todayIn(tz)
  return useMemo(() => ({ tz, today }), [tz, today])
}

const houseTz = (qc: QueryClient) => qc.getQueryData<Household>(['household'])?.timezone ?? 'America/Santiago'

// ---------------------------------------------------------------------
// Consultas individuales. Normalmente las llena home_snapshot(); estas
// funciones solo corren si falta el dato o tras una invalidación puntual.
// ---------------------------------------------------------------------

function useJoined() { return useSession().status === 'joined' }

export function useHousehold() {
  return useQuery({
    queryKey: ['household'], enabled: useJoined(),
    queryFn: () => q<Household>(supabase.from('household').select('*').eq('id', 1).single()),
  })
}

/** `fresh`: pedir siempre al servidor al montar (pantallas fuera de la sincronización, como "¿Quién eres?"). */
export function useProfiles(fresh = false) {
  return useQuery({
    queryKey: ['profiles'], enabled: useJoined(), ...(fresh ? { refetchOnMount: 'always' as const } : {}),
    queryFn: async () => num(
      await q<Profile[]>(supabase.from('profiles').select('*').eq('archived', false).order('sort_order').order('created_at')),
      ['points_multiplier'],
    ),
  })
}

export function useMe(): Profile | undefined {
  const { profileId } = useSession()
  const { data } = useProfiles()
  return data?.find((p) => p.id === profileId)
}

export function useTasks() {
  return useQuery({
    queryKey: ['tasks'], enabled: useJoined(),
    queryFn: async () => {
      const rows = await q<Task[]>(supabase.from('tasks').select('*, task_fields(*), task_packs(*)').eq('archived', false).order('sort_order').order('created_at'))
      return rows.map(sortTask)
    },
  })
}

const sortTask = (t: Task): Task => ({
  ...t,
  task_fields: [...t.task_fields].sort((a, b) => a.sort_order - b.sort_order),
  task_packs: [...(t.task_packs ?? [])].sort((a, b) => a.sort_order - b.sort_order),
})

const sortPack = (p: Pack): Pack => ({
  ...p, items: [...p.items].sort((a, b) => Number(b.standard) - Number(a.standard) || a.sort_order - b.sort_order || (a.id < b.id ? -1 : 1)),
})

/** v1.9: packs de cantidades con sus ítems (incluye archivados: la administración los restaura). */
export function usePacks() {
  return useQuery({
    queryKey: ['packs'], enabled: useJoined(),
    queryFn: async () => (await q<Pack[]>(supabase.from('packs').select('*, items:pack_items(*)').order('sort_order').order('created_at'))).map(sortPack),
  })
}

export function useZones() {
  return useQuery({
    queryKey: ['zones'], enabled: useJoined(),
    queryFn: () => q<Zone[]>(supabase.from('zones').select('*').eq('archived', false).order('sort_order').order('name')),
  })
}

export type Period = 'week' | 'month' | 'total'

function periodKey(period: Period, today: string): QueryKey {
  const r = ranges(today)
  return ['leaderboard', period, period === 'week' ? r.weekFrom : period === 'month' ? r.monthFrom : null]
}

export function useLeaderboard(period: Period) {
  const { today } = useToday()
  const r = ranges(today)
  const [from, to] = period === 'week' ? [r.weekFrom, r.weekTo] : period === 'month' ? [r.monthFrom, r.monthTo] : [null, null]
  return useQuery({
    queryKey: periodKey(period, today), enabled: useJoined(),
    queryFn: async () => num(await q<LeaderRow[]>(supabase.rpc('leaderboard', { p_from: from, p_to: to })), ['points', 'logs']),
  })
}

export function usePoints() {
  return useQuery({
    queryKey: ['points'], enabled: useJoined(),
    queryFn: async () => num(await q<PointsRow[]>(supabase.rpc('profile_points')), ['total', 'spent', 'available']),
  })
}

export function useStreaks() {
  return useQuery({
    queryKey: ['streaks'], enabled: useJoined(),
    queryFn: () => q<StreakRow[]>(supabase.rpc('streaks')),
  })
}

export function useHousePoints() {
  return useQuery({
    queryKey: ['housePoints'], enabled: useJoined(),
    queryFn: async () => Number(await q<number>(supabase.rpc('house_points'))),
  })
}

/** Favoritas, últimas respuestas y días recientes del perfil activo (unos pocos cientos de bytes). */
export function useMyStats() {
  const { profileId, ready } = useSession()
  return useQuery({
    queryKey: ['myStats', profileId], enabled: useJoined() && !!profileId,
    queryFn: async () => { await ready(); return q<MyStats>(supabase.rpc('my_task_stats')) },
  })
}

export function useFeed() {
  return useQuery({
    queryKey: ['feed'], enabled: useJoined(),
    queryFn: () => q<FeedLog[]>(supabase.from('logs').select(FEED_COLS).order('created_at', { ascending: false }).limit(FEED_MAX)),
  })
}

// ---------------------------------------------------------------------
// Carga única al abrir y al volver a la app
// ---------------------------------------------------------------------

interface Snapshot {
  household: Household; active_profile_id: string | null
  profiles: Profile[]; tasks: Task[]; zones: Zone[]; rewards?: Reward[]; packs?: Pack[]
  week: LeaderRow[]; month: LeaderRow[]; points: PointsRow[]; streaks: StreakRow[]
  house_points: number; feed: FeedLog[]; my_stats: MyStats | null
}

export async function loadSnapshot(qc: QueryClient, profileId: string | null) {
  const tz = houseTz(qc)
  const r = ranges(todayIn(tz))
  const s = await q<Snapshot>(supabase.rpc('home_snapshot', {
    p_week_from: r.weekFrom, p_week_to: r.weekTo, p_month_from: r.monthFrom, p_month_to: r.monthTo,
  }))
  // Si la zona horaria de la casa cambió y el rango no corresponde, se corrige en la próxima carga.
  const today = todayIn(s.household?.timezone ?? tz)
  const set = (k: QueryKey, v: unknown) => qc.setQueryData(k, v)
  set(['household'], s.household)
  set(['profiles'], num(s.profiles, ['points_multiplier']))
  set(['tasks'], s.tasks)
  if (s.packs) set(['packs'], s.packs)   // antes de la migración v1.9 no viene
  set(['zones'], s.zones)
  if (s.rewards) set(['rewards'], s.rewards)   // antes de la migración v1.4 no viene
  set(periodKey('week', today), num(s.week, ['points', 'logs']))
  set(periodKey('month', today), num(s.month, ['points', 'logs']))
  const pts = num(s.points, ['total', 'spent', 'available'])
  set(['points'], pts)
  set(periodKey('total', today), pts.map((p) => ({ profile_id: p.profile_id, points: p.total, logs: 0 })))
  set(['streaks'], s.streaks)
  set(['housePoints'], Number(s.house_points))
  // No pisar un registro propio que todavía se está guardando
  const temps = (qc.getQueryData<FeedLog[]>(['feed']) ?? []).filter((l) => l.id.startsWith('temp-'))
  set(['feed'], [...temps, ...s.feed])
  if (s.my_stats && profileId && s.active_profile_id === profileId) set(['myStats', profileId], s.my_stats)
}

// ---------------------------------------------------------------------
// Aplicar un registro nuevo o borrado directamente a la caché.
// Lo usan el registro optimista, deshacer y el tiempo real: sin recargas.
// ---------------------------------------------------------------------

function inRange(day: string, key: QueryKey) {
  const [, period, from] = key as [string, Period, string | null]
  if (period === 'total') return true
  if (!from || day < from) return false
  if (period === 'week') return day <= addDays(from, 6)
  return day.slice(0, 7) === from.slice(0, 7)
}

function applyLog(qc: QueryClient, log: FeedLog, sign: 1 | -1, me: string | null) {
  const d = log.points * sign
  qc.setQueryData<FeedLog[]>(['feed'], (old) => {
    if (!old) return old
    if (sign > 0) return old.some((l) => l.id === log.id) ? old : [log, ...old].slice(0, FEED_MAX)
    return old.filter((l) => l.id !== log.id)
  })
  for (const [key, rows] of qc.getQueriesData<LeaderRow[]>({ queryKey: ['leaderboard'] })) {
    if (!rows || !inRange(log.logged_on, key)) continue
    qc.setQueryData<LeaderRow[]>(key, rows.map((r) => r.profile_id === log.profile_id ? { ...r, points: r.points + d, logs: r.logs + sign } : r))
  }
  qc.setQueryData<PointsRow[]>(['points'], (old) =>
    old?.map((r) => r.profile_id === log.profile_id ? { ...r, total: r.total + d, available: r.available + d } : r))
  qc.setQueryData<number>(['housePoints'], (old) => old == null ? old : old + d)
  if (log.profile_id === me && log.task_id) {
    qc.setQueryData<MyStats>(['myStats', me], (old) => {
      if (!old) return old
      const counts = { ...old.counts, [log.task_id!]: Math.max(0, (old.counts[log.task_id!] ?? 0) + sign) }
      if (sign < 0) return { ...old, counts }
      return {
        counts,
        last_answers: { ...old.last_answers, ...log.answers },
        days: old.days.includes(log.logged_on) ? old.days : [...old.days, log.logged_on],
      }
    })
  }
}

function patchReaction(qc: QueryClient, r: Reaction, on: boolean) {
  qc.setQueryData<FeedLog[]>(['feed'], (old) => old?.map((l) => {
    if (l.id !== r.log_id) return l
    const has = l.reactions.some((x) => x.profile_id === r.profile_id && x.kind === r.kind)
    if (on && !has) return { ...l, reactions: [...l.reactions, r] }
    if (!on && has) return { ...l, reactions: l.reactions.filter((x) => !(x.profile_id === r.profile_id && x.kind === r.kind)) }
    return l
  }))
}

// Cambios propios: el servidor los devuelve por tiempo real, pero ya están aplicados.
const ownIds = new Set<string>()
let registering = 0

let streakTimer: ReturnType<typeof setTimeout> | undefined
function refreshStreaksSoon(qc: QueryClient) {
  clearTimeout(streakTimer)
  streakTimer = setTimeout(() => qc.invalidateQueries({ queryKey: ['streaks'] }), 800)
}

// ---------------------------------------------------------------------
// Mutaciones
// ---------------------------------------------------------------------

export interface RegisterVars {
  taskId: string
  answers: Record<string, string | boolean>
  quantities: Record<string, number>
  note: string | null
  /** Lo que se espera del servidor, para mostrarlo antes de que responda. */
  preview: { points: number; taskName: string; taskIcon: string; zoneId: string | null; featured: boolean; today: string }
}

export function useRegister() {
  const qc = useQueryClient()
  const { ready, profileId } = useSession()
  return useMutation({
    mutationFn: async (v: RegisterVars) => {
      await ready()   // si se acaba de cambiar de perfil, esperar a que el servidor lo tenga
      return q<Log>(supabase.rpc('register_log', { p_task: v.taskId, p_answers: v.answers, p_note: v.note, p_quantities: v.quantities }))
    },
    onMutate: (v) => {
      registering++
      const temp: FeedLog = {
        id: 'temp-' + crypto.randomUUID(), profile_id: profileId!, task_id: v.taskId, task_name: v.preview.taskName,
        task_icon: v.preview.taskIcon, base_points: v.preview.points, multiplier: 1, points: v.preview.points,
        featured: v.preview.featured, zone_id: v.preview.zoneId, answers: v.answers, quantities: v.quantities, note: v.note,
        logged_on: v.preview.today, created_at: new Date().toISOString(), reactions: [],
      }
      applyLog(qc, temp, 1, profileId)
      return { temp }
    },
    onSuccess: (log, _v, ctx) => {
      ownIds.add(log.id)
      const real: FeedLog = { ...log, reactions: [] }
      if (real.points !== ctx.temp.points || real.logged_on !== ctx.temp.logged_on) {
        applyLog(qc, ctx.temp, -1, profileId)
        applyLog(qc, real, 1, profileId)
      } else {
        qc.setQueryData<FeedLog[]>(['feed'], (old) => old?.map((l) => l.id === ctx.temp.id ? real : l))
      }
      refreshStreaksSoon(qc)
      ANALYSIS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
    },
    onError: (_e, _v, ctx) => { if (ctx) applyLog(qc, ctx.temp, -1, profileId) },
    onSettled: () => { registering-- },
  })
}

export type ApprovalResult = { status: 'ok'; log: Log } | { status: 'wrong_pin' } | { status: 'locked' }

/**
 * Registro con aprobación: otra persona escribe su PIN. No es optimista
 * (un PIN incorrecto no debe mostrar puntos); se aplica a la caché al confirmar.
 */
export function useRegisterApproved() {
  const qc = useQueryClient()
  const { ready, profileId } = useSession()
  return useMutation({
    mutationFn: async (v: Omit<RegisterVars, 'preview'> & { pin: string }) => {
      await ready()
      return q<ApprovalResult>(supabase.rpc('register_approved', { p_task: v.taskId, p_answers: v.answers, p_note: v.note, p_pin: v.pin, p_quantities: v.quantities }))
    },
    onMutate: () => { registering++ },
    onSettled: () => { registering-- },
    onSuccess: (r) => {
      if (r.status !== 'ok') return
      ownIds.add(r.log.id)
      applyLog(qc, { ...r.log, reactions: [] }, 1, profileId)
      refreshStreaksSoon(qc)
      ANALYSIS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
    },
  })
}

export function useUndo() {
  const qc = useQueryClient()
  const { profileId } = useSession()
  return useMutation({
    mutationFn: async (logId: string) => {
      const rows = await q<Log[]>(supabase.from('logs').delete().eq('id', logId).select('id'))
      if (!rows.length) throw new Error('Ya pasó el tiempo para deshacer.')
    },
    // Optimista: desaparece de la pantalla de inmediato; si falla, vuelve.
    onMutate: (logId) => {
      ownIds.add(logId)
      const log = qc.getQueryData<FeedLog[]>(['feed'])?.find((l) => l.id === logId)
      if (log) applyLog(qc, log, -1, profileId)
      return { log }
    },
    onError: (_e, _id, ctx) => { if (ctx?.log) applyLog(qc, ctx.log, 1, profileId) },
    onSuccess: () => {
      refreshStreaksSoon(qc)
      qc.invalidateQueries({ queryKey: ['myStats'] })   // días y últimas respuestas exactos
      ANALYSIS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
    },
  })
}

export function useToggleReaction() {
  const qc = useQueryClient()
  const { profileId, ready } = useSession()
  return useMutation({
    mutationFn: async (v: { logId: string; kind: ReactionKind; on: boolean }) => {
      await ready()
      if (v.on) await q(supabase.from('reactions').insert({ log_id: v.logId, profile_id: profileId, kind: v.kind }))
      else await q(supabase.from('reactions').delete().match({ log_id: v.logId, profile_id: profileId, kind: v.kind }))
    },
    onMutate: (v) => {
      const r: Reaction = { log_id: v.logId, profile_id: profileId!, kind: v.kind, created_at: new Date().toISOString() }
      patchReaction(qc, r, v.on)
      return { r }
    },
    onError: (_e, v, ctx) => { if (ctx) patchReaction(qc, ctx.r, !v.on) },
  })
}

// ---------------------------------------------------------------------
// Sincronización: carga única + tiempo real aplicado a la caché
// ---------------------------------------------------------------------

// Vistas de análisis: solo se recargan las que están en pantalla.
const ANALYSIS = ['heat', 'day', 'stats', 'summary', 'history', 'badges']

const INVALIDATE: Record<string, string[]> = {
  redemptions: ['points', 'redemptions', 'badges'],
  profiles: ['profiles', 'leaderboard', 'points', 'streaks', 'admin'],
  tasks: ['tasks', 'summary', 'admin'],
  task_fields: ['tasks', 'admin'],
  task_packs: ['tasks', 'admin'],
  packs: ['packs', 'admin'],
  pack_items: ['packs', 'admin'],
  zones: ['zones', 'stats', 'admin', 'badges'],
  rewards: ['rewards', 'admin'],
  household: ['household'],
}

export function useDataSync() {
  const qc = useQueryClient()
  const { status, refresh, profileId, ready } = useSession()
  const me = useRef(profileId)
  me.current = profileId

  // Carga única al entrar y al cambiar de perfil
  useEffect(() => {
    if (status !== 'joined') return
    void ready().then(() => loadSnapshot(qc, me.current)).catch(() => { /* se queda con la caché; reintenta al volver */ })
  }, [status, profileId, qc, ready])

  useEffect(() => {
    if (status !== 'joined') return
    const pending = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | undefined
    const invalidate = (keys: string[]) => {
      keys.forEach((k) => pending.add(k))
      clearTimeout(timer)
      timer = setTimeout(() => { pending.forEach((k) => qc.invalidateQueries({ queryKey: [k] })); pending.clear() }, 300)
    }

    const onLog = (p: RealtimePostgresChangesPayload<Log>) => {
      if (p.eventType === 'INSERT') {
        const log = p.new
        if (ownIds.has(log.id)) return
        if (log.profile_id === me.current && registering > 0) return   // nuestro registro en curso
        applyLog(qc, { ...log, reactions: [] }, 1, me.current)
        refreshStreaksSoon(qc)
        invalidate(ANALYSIS)
      } else if (p.eventType === 'DELETE') {
        const old = p.old as Log
        if (!old.id || ownIds.has(old.id)) return
        if (old.points == null) { invalidate(['feed', 'leaderboard', 'points', 'housePoints']); return }
        applyLog(qc, { ...old, reactions: [] }, -1, me.current)
        refreshStreaksSoon(qc)
        invalidate(ANALYSIS)
      } else {
        invalidate(['feed', 'leaderboard', 'points', 'housePoints', 'streaks', ...ANALYSIS])   // edición del admin
      }
    }
    const onReaction = (p: RealtimePostgresChangesPayload<Reaction>) => {
      if (p.eventType === 'INSERT') patchReaction(qc, p.new, true)
      else if (p.eventType === 'DELETE' && (p.old as Reaction).log_id) patchReaction(qc, p.old as Reaction, false)
    }

    let channel = subscribe()
    function subscribe() {
      const ch = supabase.channel('casa')
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'logs' }, onLog)
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'reactions' }, onReaction)
      for (const table of Object.keys(INVALIDATE)) {
        ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => invalidate(INVALIDATE[table]))
      }
      ch.subscribe()
      return ch
    }

    // iOS corta las conexiones en segundo plano: al volver, reconectar y resincronizar
    // todo de una vez (también corrige cualquier evento perdido mientras dormía).
    const off = onResume(() => {
      void refresh()
      void loadSnapshot(qc, me.current).catch(() => {})
      if (channel.state !== 'joined' && channel.state !== 'joining') {
        void supabase.removeChannel(channel)
        channel = subscribe()
      }
    })

    return () => { off(); clearTimeout(timer); void supabase.removeChannel(channel) }
  }, [status, qc, refresh])
}

// ---------------------------------------------------------------------
// Análisis (fase 2): el servidor agrega, el teléfono solo recibe resultados
// ---------------------------------------------------------------------

export interface DayActivity { day: string; logs: number; points: number; people: number }
export interface StatsRange {
  by_person: { profile_id: string; logs: number; points: number; top_task: string | null }[]
  by_task: { task_id: string | null; name: string; icon: string; logs: number; people: Record<string, number> }[]
  by_zone: { zone_id: string; name: string; logs: number }[]
  total_logs: number; total_points: number
}
export interface WeeklySummary {
  from: string; to: string; total_logs: number; total_points: number
  people: { profile_id: string; points: number; logs: number }[]
  most_task: { task_id: string; name: string; icon: string; logs: number } | null
  least_task: { task_id: string; name: string; icon: string; logs: number } | null
  days: { day: string; logs: number; points: number }[]
}

export function useDailyActivity(from: string, to: string) {
  return useQuery({
    queryKey: ['heat', from, to], enabled: useJoined(), refetchOnMount: true, staleTime: 60_000,
    queryFn: async () => num(await q<DayActivity[]>(supabase.rpc('daily_activity', { p_from: from, p_to: to })), ['logs', 'points', 'people']),
  })
}

export function useDayLogs(day: string | null) {
  return useQuery({
    queryKey: ['day', day], enabled: useJoined() && !!day, refetchOnMount: true, staleTime: 60_000,
    queryFn: () => q<FeedLog[]>(supabase.from('logs').select(FEED_COLS).eq('logged_on', day!).order('created_at', { ascending: false })),
  })
}

export function useStats(from: string, to: string) {
  return useQuery({
    queryKey: ['stats', from, to], enabled: useJoined(), refetchOnMount: true, staleTime: 60_000,
    queryFn: () => q<StatsRange>(supabase.rpc('stats_range', { p_from: from, p_to: to })),
  })
}

export function useWeeklySummary(from: string) {
  return useQuery({
    queryKey: ['summary', from], enabled: useJoined(), refetchOnMount: true, staleTime: 60_000,
    queryFn: () => q<WeeklySummary>(supabase.rpc('weekly_summary', { p_from: from })),
  })
}

export interface HistoryFilters { profile?: string; task?: string; from?: string; to?: string }
const PAGE = 30

function historyQuery(f: HistoryFilters, cols: string) {
  let qb = supabase.from('logs').select(cols)
  if (f.profile) qb = qb.eq('profile_id', f.profile)
  if (f.task) qb = qb.eq('task_id', f.task)
  if (f.from) qb = qb.gte('logged_on', f.from)
  if (f.to) qb = qb.lte('logged_on', f.to)
  return qb.order('created_at', { ascending: false }).order('id', { ascending: false })
}

/** Historial paginado por cursor: nunca baja todo de una vez. */
export function useHistory(f: HistoryFilters, detailed = false) {
  return useInfiniteQuery({
    queryKey: ['history', f, detailed], enabled: useJoined(), refetchOnMount: true, staleTime: 60_000,
    initialPageParam: null as { created_at: string; id: string } | null,
    queryFn: async ({ pageParam }) => {
      let qb = historyQuery(f, detailed ? FEED_COLS + ', answers, approved_by' : FEED_COLS)
      if (pageParam) qb = qb.or(`created_at.lt.${pageParam.created_at},and(created_at.eq.${pageParam.created_at},id.lt.${pageParam.id})`)
      return q<FeedLog[]>(qb.limit(PAGE))
    },
    getNextPageParam: (last) => last.length < PAGE ? null : { created_at: last[last.length - 1].created_at, id: last[last.length - 1].id },
  })
}

/** Todos los registros de un filtro, en bloques de 1000 (para exportar). */
export async function fetchAllForExport(f: HistoryFilters): Promise<Log[]> {
  const out: Log[] = []
  for (let from = 0; ; from += 1000) {
    const rows = await q<Log[]>(historyQuery(f, '*').range(from, from + 999))
    out.push(...rows)
    if (rows.length < 1000) return out
  }
}

// ---------------------------------------------------------------------
// Fase 3: premios, canjes e insignias
// ---------------------------------------------------------------------

export function useRewards() {
  return useQuery({
    queryKey: ['rewards'], enabled: useJoined(),
    queryFn: () => q<Reward[]>(supabase.from('rewards').select('*').eq('archived', false).order('sort_order').order('cost')),
  })
}

/** Canjes recientes de un perfil (o de toda la casa si no se indica). */
export function useRedemptions(profileId?: string | null, limit = 20) {
  return useQuery({
    queryKey: ['redemptions', profileId ?? 'all', limit], enabled: useJoined(), refetchOnMount: true, staleTime: 60_000,
    queryFn: () => {
      let qb = supabase.from('redemptions').select('*')
      if (profileId) qb = qb.eq('profile_id', profileId)
      return q<Redemption[]>(qb.order('created_at', { ascending: false }).limit(limit))
    },
  })
}

/** Canjear: los puntos disponibles bajan al instante; los totales (ranking) no cambian. */
export function useRedeem() {
  const qc = useQueryClient()
  const { ready, profileId } = useSession()
  const patch = (cost: number) => qc.setQueryData<PointsRow[]>(['points'], (old) =>
    old?.map((r) => r.profile_id === profileId ? { ...r, spent: r.spent + cost, available: r.available - cost } : r))
  return useMutation({
    mutationFn: async (reward: Reward) => {
      await ready()
      return q<Redemption>(supabase.rpc('redeem_reward', { p_reward: reward.id }))
    },
    onMutate: (reward) => { patch(reward.cost) },
    onError: (_e, reward) => { patch(-reward.cost) },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['points'] })
      qc.invalidateQueries({ queryKey: ['redemptions'] })
      qc.invalidateQueries({ queryKey: ['badges'] })
    },
  })
}

export function useBadges(profileId?: string | null) {
  const { profileId: me, ready } = useSession()
  const who = profileId ?? me
  return useQuery({
    queryKey: ['badges', who], enabled: useJoined() && !!who, refetchOnMount: true, staleTime: 60_000,
    queryFn: async () => {
      await ready()
      return num((await q<Badge[] | null>(supabase.rpc('my_badges', { p_profile: who }))) ?? [], ['progress', 'goal'])
    },
  })
}

// ---------------------------------------------------------------------
// Fase 4: administración. Las listas incluyen lo archivado (para restaurar).
// Tras cada cambio se recarga el snapshot: la app de quien administra queda al día
// sin esperar al tiempo real (que igual llega al resto de los teléfonos).
// ---------------------------------------------------------------------

type AdminTable = 'tasks' | 'zones' | 'rewards' | 'profiles'

export function useAdminList<T>(table: AdminTable) {
  const me = useMe()
  return useQuery({
    queryKey: ['admin', table], enabled: useJoined() && me?.role === 'admin', refetchOnMount: true, staleTime: 30_000,
    queryFn: async () => {
      const rows = await q<(T & { sort_order: number })[]>(supabase.from(table).select(table === 'tasks' ? '*, task_fields(*), task_packs(*)' : '*')
        .order('sort_order').order(table === 'rewards' ? 'cost' : 'name'))
      if (table === 'profiles') return num(rows as unknown as Profile[], ['points_multiplier']) as unknown as T[]
      if (table === 'tasks') return (rows as unknown as Task[]).map(sortTask) as unknown as T[]
      return rows as T[]
    },
  })
}

export function useDevices() {
  const me = useMe()
  return useQuery({
    queryKey: ['admin', 'devices'], enabled: useJoined() && me?.role === 'admin', refetchOnMount: true, staleTime: 30_000,
    queryFn: () => q<import('./types').Device[]>(supabase.from('devices').select('*').order('last_seen_at', { ascending: false })),
  })
}

/** Ejecuta un cambio de administración y deja la caché al día. */
export function useAdmin() {
  const qc = useQueryClient()
  const { profileId, ready } = useSession()
  return useMutation({
    mutationFn: async (fn: () => PromiseLike<{ data: unknown; error: unknown }>) => { await ready(); return q<unknown>(fn()) },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin'] })
      qc.invalidateQueries({ queryKey: ['redemptions'] })
      void loadSnapshot(qc, profileId).catch(() => {})
    },
  })
}

export interface AdminOverview { task_uses: Record<string, number>; zone_uses: Record<string, number>; trusted_devices: Record<string, number> }
/** Conteos del panel de escritorio (v1.8): usos de tareas (30 días), registros por zona, teléfonos sin PIN. */
export function useAdminOverview() {
  return useQuery({
    queryKey: ['admin', 'overview'], enabled: useJoined(), staleTime: 60_000, refetchOnMount: 'always',
    queryFn: async () => q<AdminOverview>(supabase.rpc('admin_overview')),
  })
}

/** Editar o borrar cualquier registro (solo admin). Los totales los ajustan los triggers. */
export function useAdminLog() {
  const qc = useQueryClient()
  const { profileId, ready } = useSession()
  const after = () => {
    refreshStreaksSoon(qc)
    ANALYSIS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
    void loadSnapshot(qc, profileId).catch(() => {})
  }
  const save = useMutation({
    mutationFn: async (v: { id: string; points: number; zone_id: string | null }) => {
      await ready()
      const rows = await q<Log[]>(supabase.from('logs').update({ points: v.points, zone_id: v.zone_id }).eq('id', v.id).select('id'))
      if (!rows.length) throw new Error('No se pudo guardar: el registro ya no existe o no tienes permiso.')
    },
    onSuccess: after,
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      await ready()
      ownIds.add(id)   // el snapshot ya lo descuenta: ignorar el eco del tiempo real
      const rows = await q<Log[]>(supabase.from('logs').delete().eq('id', id).select('id'))
      if (!rows.length) { ownIds.delete(id); throw new Error('No se pudo eliminar: el registro ya no existe o no tienes permiso.') }
    },
    onSuccess: after,
  })
  // Acciones sobre varios registros a la vez (escritorio, v1.8)
  const removeMany = useMutation({
    mutationFn: async (ids: string[]) => {
      await ready()
      ids.forEach((id) => ownIds.add(id))
      const rows = await q<Log[]>(supabase.from('logs').delete().in('id', ids).select('id'))
      const gone = new Set(rows.map((r) => r.id))
      ids.forEach((id) => { if (!gone.has(id)) ownIds.delete(id) })
      if (rows.length < ids.length) throw new Error(`Se eliminaron ${rows.length} de ${ids.length}.`)
    },
    onSettled: after,
  })
  const zoneMany = useMutation({
    mutationFn: async (v: { ids: string[]; zone_id: string | null }) => {
      await ready()
      await q<Log[]>(supabase.from('logs').update({ zone_id: v.zone_id }).in('id', v.ids).select('id'))
    },
    onSettled: after,
  })
  return { save, remove, removeMany, zoneMany }
}
