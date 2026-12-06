import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { configured, errMsg, supabase } from './supabase'
import { store } from './native'

// Perfiles ya desbloqueados con PIN en este teléfono (v1.7). Es solo una pista para no
// mostrar el teclado; quien decide es el servidor (device_trust).
const trusted = () => new Set(store.get<string[]>('trusted', []))
export const isTrustedHere = (id: string) => trusted().has(id)
function setTrusted(id: string, on: boolean) {
  const s = trusted(); if (on) s.add(id); else s.delete(id)
  store.set('trusted', [...s])
}
/** Volver a pedir el PIN de este perfil en este teléfono. */
export async function forgetProfileHere(id: string) {
  setTrusted(id, false)
  await supabase.rpc('forget_profile_here', { p_profile: id })
}

/**
 * Estado del dispositivo:
 *  loading     arrancando
 *  unconfigured faltan las variables de entorno de Supabase
 *  empty       la casa no existe todavía (primer uso)
 *  locked      este teléfono no está vinculado a la casa
 *  joined      vinculado; puede elegir perfil
 *  error       no se pudo iniciar (sin red, anónimos desactivados, etc.)
 */
export type DeviceStatus = 'loading' | 'unconfigured' | 'empty' | 'locked' | 'joined' | 'error'

interface UndoInfo { logId: string; points: number; taskName: string; expiresAt: number }

interface SessionCtx {
  status: DeviceStatus
  error: string | null
  /** Perfil activo en el servidor para este dispositivo. */
  profileId: string | null
  /** Si es false, la app abre en la pantalla de perfiles aunque haya perfil activo. */
  remember: boolean
  setRemember: (v: boolean) => void
  refresh: () => Promise<void>
  enterProfile: (id: string, pin?: string, apply?: boolean) => Promise<'ok' | 'wrong_pin' | 'locked' | 'need_pin'>
  /** Cambio instantáneo a un perfil sin PIN: la UI cambia ya y el servidor se confirma detrás. */
  switchProfile: (id: string) => Promise<void>
  /** Espera a que el servidor tenga el perfil activo correcto (antes de escribir). */
  ready: () => Promise<void>
  leaveProfile: () => Promise<void>
  undo: UndoInfo | null
  setUndo: (u: UndoInfo | null) => void
}

const Ctx = createContext<SessionCtx | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  // Arranque optimista: si la última vez este teléfono estaba vinculado, se muestra la app
  // de inmediato con la caché y se revalida con el servidor en segundo plano.
  const [status, setStatusState] = useState<DeviceStatus>(() =>
    !configured ? 'unconfigured' : store.get<string | null>('status', null) === 'joined' ? 'joined' : 'loading')
  const setStatus = useCallback((st: DeviceStatus) => {
    setStatusState(st)
    if (st === 'joined' || st === 'locked' || st === 'empty') store.set('status', st)
  }, [])
  const pendingSwitch = useRef<Promise<void>>(Promise.resolve())
  const [error, setError] = useState<string | null>(null)
  const [profileId, setProfileId] = useState<string | null>(() => store.get<string | null>('profile', null))
  const [remember, setRememberState] = useState<boolean>(() => store.get('remember', true))
  const [undo, setUndoState] = useState<UndoInfo | null>(() => {
    const u = store.get<UndoInfo | null>('undo', null)
    return u && u.expiresAt > Date.now() ? u : null
  })

  const setUndo = useCallback((u: UndoInfo | null) => {
    setUndoState(u)
    if (u) store.set('undo', u); else store.del('undo')
  }, [])

  const setRemember = useCallback((v: boolean) => { setRememberState(v); store.set('remember', v) }, [])

  const refresh = useCallback(async () => {
    if (!configured) return
    try {
      let { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        const { data, error } = await supabase.auth.signInAnonymously()
        if (error) {
          if (/anonymous/i.test(error.message)) throw new Error('Activa "Anonymous sign-ins" en Supabase (Authentication > Sign In / Providers).')
          throw error
        }
        session = data.session
      }
      const { data: st, error: e1 } = await supabase.rpc('setup_status')
      if (e1) throw e1
      if (st === 'joined') {
        const { data: dev, error: e2 } = await supabase.from('devices').select('active_profile_id').eq('user_id', session!.user.id).maybeSingle()
        if (e2) throw e2
        const pid = (dev?.active_profile_id as string | null) ?? null
        if (!switching.current) { setProfileId(pid); store.set('profile', pid) }
      } else {
        setProfileId(null)
        store.del('profile')
      }
      setError(null)
      await pendingSwitch.current.catch(() => {})
      setStatus(st as DeviceStatus)
    } catch (e) {
      // Sin red pero con datos en caché: seguir con lo último conocido.
      if (store.get<string | null>('status', null) === 'joined' && store.get<string | null>('profile', null)) {
        setStatus('joined')
        return
      }
      setError(errMsg(e))
      setStatus('error')
    }
  }, [setStatus])

  useEffect(() => { void refresh() }, [refresh])

  const enterProfile = useCallback(async (id: string, pin?: string, apply = true) => {
    const { data, error } = await supabase.rpc('enter_profile', { p_profile: id, p_pin: pin ?? null })
    if (error) throw error
    if (data === 'need_pin') setTrusted(id, false)
    if (data === 'ok' && pin) setTrusted(id, true)
    if (data === 'ok' && apply) {
      setUndo(null)
      setProfileId(id)
      store.set('profile', id)
      qc.invalidateQueries()
    }
    return data as 'ok' | 'wrong_pin' | 'locked' | 'need_pin'
  }, [qc, setUndo])

  const switching = useRef(0)
  const switchProfile = useCallback((id: string) => {
    const prev = profileId
    setProfileId(id); store.set('profile', id); setUndo(null)
    switching.current++
    pendingSwitch.current = (async () => {
      const { data, error } = await supabase.rpc('enter_profile', { p_profile: id, p_pin: null })
      if (data === 'need_pin') setTrusted(id, false)
      if (error || data !== 'ok') {
        setProfileId(prev); store.set('profile', prev)
        throw error ?? new Error('No se pudo cambiar de perfil')
      }
      qc.invalidateQueries({ queryKey: ['myStats', id] })
    })().finally(() => { switching.current-- })
    pendingSwitch.current.catch(() => {})
    return pendingSwitch.current
  }, [profileId, qc, setUndo])

  const ready = useCallback(() => pendingSwitch.current, [])

  const leaveProfile = useCallback(async () => {
    setProfileId(null)
    store.del('profile')
    setUndo(null)
    await supabase.rpc('leave_profile')
  }, [setUndo])

  const value = useMemo<SessionCtx>(() => ({
    status, error, profileId, remember, setRemember, refresh, enterProfile, switchProfile, ready, leaveProfile, undo, setUndo,
  }), [status, error, profileId, remember, setRemember, refresh, enterProfile, switchProfile, ready, leaveProfile, undo, setUndo])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useSession() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useSession fuera de SessionProvider')
  return c
}
