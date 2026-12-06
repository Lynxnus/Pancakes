import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configured = Boolean(url && key)

export const supabase = createClient(url ?? 'http://localhost', key ?? 'missing', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'pk.auth',
  },
  realtime: { params: { eventsPerSecond: 10 } },
})

export const SUPABASE_URL = url

/** Mensaje legible a partir de un error de Supabase/Postgres. */
export function errMsg(e: unknown): string {
  if (!navigator.onLine) return 'Sin conexión. Revisa tu internet e intenta de nuevo.'
  if (e && typeof e === 'object' && 'message' in e) {
    const m = String((e as { message: unknown }).message)
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'No se pudo conectar. Intenta de nuevo.'
    return m
  }
  return 'Algo salió mal. Intenta de nuevo.'
}
