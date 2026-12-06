import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query'
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { useSession } from './session'
import { onResume } from './native'
import { addDays, monthStart, todayIn, weekStart } from './dates'
import type {
  FeedLog, Household, LeaderRow, Log, PointsRow, Profile, Reaction, ReactionKind, StreakRow, Task, Zone,
} from './types'

async function q<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await p
  if (error) throw error
  return data as T
}

const num = <T extends object>(rows: T[], keys: (keyof T)[]) =>
  rows.map((r) => { const o = { ...r }; for (const k of keys) (o[k] as unknown) = Number(r[k]); return o })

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

export function useProfiles() {
  return useQuery({
    queryKey: ['profiles'], enabled: useJoined(),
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
      const rows = await q<Task[]>(supabase.from('tasks').select('*, task_fields(*)').eq('archived', false).order('sort_order').order('created_at'))
      return rows.map((t) => ({ ...t, task_fields: [...t.task_fields].sort((a, b) => a.sort_order - b.sort_order) }))
    },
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
  profiles: Profile[]; tasks: Task[]; zones: Zone[]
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
  set(['zones'], s.zones)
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
      return q<Log>(supabase.rpc('register_log', { p_task: v.taskId, p_answers: v.answers, p_note: v.note }))
    },
    onMutate: (v) => {
      registering++
      const temp: FeedLog = {
        id: 'temp-' + crypto.randomUUID(), profile_id: profileId!, task_id: v.taskId, task_name: v.preview.taskName,
        task_icon: v.preview.taskIcon, base_points: v.preview.points, multiplier: 1, points: v.preview.points,
        featured: v.preview.featured, zone_id: v.preview.zoneId, answers: v.answers, note: v.note,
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
    },
    onError: (_e, _v, ctx) => { if (ctx) applyLog(qc, ctx.temp, -1, profileId) },
    onSettled: () => { registering-- },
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

const INVALIDATE: Record<string, string[]> = {
  redemptions: ['points'],
  profiles: ['profiles', 'leaderboard', 'points', 'streaks'],
  tasks: ['tasks'],
  task_fields: ['tasks'],
  zones: ['zones'],
  rewards: ['rewards'],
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
      } else if (p.eventType === 'DELETE') {
        const old = p.old as Log
        if (!old.id || ownIds.has(old.id)) return
        if (old.points == null) { invalidate(['feed', 'leaderboard', 'points', 'housePoints']); return }
        applyLog(qc, { ...old, reactions: [] }, -1, me.current)
        refreshStreaksSoon(qc)
      } else {
        invalidate(['feed', 'leaderboard', 'points', 'housePoints', 'streaks'])   // edición del admin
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
