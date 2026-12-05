import { useEffect, useMemo } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { supabase } from './supabase'
import { useSession } from './session'
import { onResume } from './native'
import { addDays, monthStart, todayIn, weekStart } from './dates'
import type {
  FeedLog, Household, LeaderRow, Log, PointsRow, Profile, ReactionKind, StreakRow, Task, Zone,
} from './types'

async function q<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await p
  if (error) throw error
  return data as T
}

const num = <T extends object>(rows: T[], keys: (keyof T)[]) =>
  rows.map((r) => { const o = { ...r }; for (const k of keys) (o[k] as unknown) = Number(r[k]); return o })

// ---------------------------------------------------------------------
// Catálogos
// ---------------------------------------------------------------------

export function useHousehold() {
  const { status } = useSession()
  return useQuery({
    queryKey: ['household'],
    enabled: status === 'joined',
    queryFn: () => q<Household>(supabase.from('household').select('*').eq('id', 1).single()),
    staleTime: 60_000,
  })
}

/** Zona horaria y "hoy" de la casa. */
export function useToday() {
  const { data: house } = useHousehold()
  const tz = house?.timezone ?? 'America/Santiago'
  return useMemo(() => ({ tz, today: todayIn(tz) }), [tz])
}

export function useProfiles() {
  const { status } = useSession()
  return useQuery({
    queryKey: ['profiles'],
    enabled: status === 'joined',
    queryFn: async () => num(
      await q<Profile[]>(supabase.from('profiles').select('*').eq('archived', false).order('sort_order').order('created_at')),
      ['points_multiplier'],
    ),
    staleTime: 60_000,
  })
}

export function useMe(): Profile | undefined {
  const { profileId } = useSession()
  const { data } = useProfiles()
  return data?.find((p) => p.id === profileId)
}

export function useTasks() {
  const { status } = useSession()
  return useQuery({
    queryKey: ['tasks'],
    enabled: status === 'joined',
    queryFn: async () => {
      const rows = await q<Task[]>(supabase.from('tasks').select('*, task_fields(*)').eq('archived', false).order('sort_order').order('created_at'))
      return rows.map((t) => ({ ...t, task_fields: [...t.task_fields].sort((a, b) => a.sort_order - b.sort_order) }))
    },
    staleTime: 60_000,
  })
}

export function useZones() {
  const { status } = useSession()
  return useQuery({
    queryKey: ['zones'],
    enabled: status === 'joined',
    queryFn: () => q<Zone[]>(supabase.from('zones').select('*').eq('archived', false).order('sort_order').order('name')),
    staleTime: 60_000,
  })
}

// ---------------------------------------------------------------------
// Puntos, ranking y rachas
// ---------------------------------------------------------------------

export type Period = 'week' | 'month' | 'total'

export function periodRange(period: Period, today: string): [string | null, string | null] {
  if (period === 'week') return [weekStart(today), addDays(weekStart(today), 6)]
  if (period === 'month') return [monthStart(today), today]
  return [null, null]
}

export function useLeaderboard(period: Period) {
  const { status } = useSession()
  const { today } = useToday()
  const [from, to] = periodRange(period, today)
  return useQuery({
    queryKey: ['leaderboard', period, from],
    enabled: status === 'joined',
    queryFn: async () => num(await q<LeaderRow[]>(supabase.rpc('leaderboard', { p_from: from, p_to: to })), ['points', 'logs']),
  })
}

export function usePoints() {
  const { status } = useSession()
  return useQuery({
    queryKey: ['points'],
    enabled: status === 'joined',
    queryFn: async () => num(await q<PointsRow[]>(supabase.rpc('profile_points')), ['total', 'spent', 'available']),
  })
}

export function useStreaks() {
  const { status } = useSession()
  return useQuery({
    queryKey: ['streaks'],
    enabled: status === 'joined',
    queryFn: () => q<StreakRow[]>(supabase.rpc('streaks')),
  })
}

export function useHousePoints() {
  const { status } = useSession()
  return useQuery({
    queryKey: ['housePoints'],
    enabled: status === 'joined',
    queryFn: async () => Number(await q<number>(supabase.rpc('house_points'))),
  })
}

// ---------------------------------------------------------------------
// Registros
// ---------------------------------------------------------------------

/** Mis registros de los últimos 90 días: frecuencia de tareas, respuestas por defecto y semana. */
export function useMyLogs() {
  const { status, profileId } = useSession()
  const { today } = useToday()
  return useQuery({
    queryKey: ['myLogs', profileId],
    enabled: status === 'joined' && !!profileId,
    queryFn: () => q<Log[]>(
      supabase.from('logs').select('*').eq('profile_id', profileId!).gte('logged_on', addDays(today, -90))
        .order('created_at', { ascending: false }).limit(500),
    ),
  })
}

export function useFeed() {
  const { status } = useSession()
  return useQuery({
    queryKey: ['feed'],
    enabled: status === 'joined',
    queryFn: () => q<FeedLog[]>(supabase.from('logs').select('*, reactions(*)').order('created_at', { ascending: false }).limit(40)),
  })
}

export function useRegister() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: { taskId: string; answers: Record<string, string | boolean>; note: string | null }) =>
      q<Log>(supabase.rpc('register_log', { p_task: v.taskId, p_answers: v.answers, p_note: v.note })),
    onSettled: () => invalidateActivity(qc),
  })
}

export function useUndo() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (logId: string) => {
      const rows = await q<Log[]>(supabase.from('logs').delete().eq('id', logId).select('id'))
      if (!rows.length) throw new Error('Ya pasó el tiempo para deshacer.')
    },
    onSettled: () => invalidateActivity(qc),
  })
}

export function useToggleReaction() {
  const qc = useQueryClient()
  const { profileId } = useSession()
  return useMutation({
    mutationFn: async (v: { logId: string; kind: ReactionKind; on: boolean }) => {
      if (v.on) await q(supabase.from('reactions').insert({ log_id: v.logId, profile_id: profileId, kind: v.kind }))
      else await q(supabase.from('reactions').delete().match({ log_id: v.logId, profile_id: profileId, kind: v.kind }))
    },
    // Optimista: la reacción aparece al instante
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ['feed'] })
      const prev = qc.getQueryData<FeedLog[]>(['feed'])
      qc.setQueryData<FeedLog[]>(['feed'], (old) => old?.map((l) => l.id !== v.logId ? l : {
        ...l,
        reactions: v.on
          ? [...l.reactions, { log_id: l.id, profile_id: profileId!, kind: v.kind, created_at: new Date().toISOString() }]
          : l.reactions.filter((r) => !(r.profile_id === profileId && r.kind === v.kind)),
      }))
      return { prev }
    },
    onError: (_e, _v, ctx) => { if (ctx?.prev) qc.setQueryData(['feed'], ctx.prev) },
    onSettled: () => qc.invalidateQueries({ queryKey: ['feed'] }),
  })
}

function invalidateActivity(qc: QueryClient) {
  for (const k of ['feed', 'myLogs', 'leaderboard', 'points', 'streaks', 'housePoints']) {
    qc.invalidateQueries({ queryKey: [k] })
  }
}

// ---------------------------------------------------------------------
// Tiempo real: cualquier cambio en la casa refresca lo que corresponde
// ---------------------------------------------------------------------

const TABLE_KEYS: Record<string, string[]> = {
  logs: ['feed', 'myLogs', 'leaderboard', 'points', 'streaks', 'housePoints'],
  reactions: ['feed'],
  redemptions: ['points'],
  profiles: ['profiles', 'leaderboard', 'points', 'streaks'],
  tasks: ['tasks'],
  task_fields: ['tasks'],
  zones: ['zones'],
  rewards: ['rewards'],
  household: ['household'],
}

export function useRealtime() {
  const qc = useQueryClient()
  const { status, refresh } = useSession()

  useEffect(() => {
    if (status !== 'joined') return
    const pending = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | undefined
    const flush = () => { pending.forEach((k) => qc.invalidateQueries({ queryKey: [k] })); pending.clear() }

    let channel = subscribe()
    function subscribe() {
      const ch = supabase.channel('casa')
      for (const table of Object.keys(TABLE_KEYS)) {
        ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
          TABLE_KEYS[table].forEach((k) => pending.add(k))
          clearTimeout(timer)
          timer = setTimeout(flush, 250)
        })
      }
      ch.subscribe()
      return ch
    }

    // iOS corta las conexiones en segundo plano: al volver, reconectar y refrescar todo.
    const off = onResume(() => {
      void refresh()
      qc.invalidateQueries()
      if (channel.state !== 'joined' && channel.state !== 'joining') {
        void supabase.removeChannel(channel)
        channel = subscribe()
      }
    })

    return () => { off(); clearTimeout(timer); void supabase.removeChannel(channel) }
  }, [status, qc, refresh])
}
