import { useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useHousePoints, useMe, useToday, useUndo } from '../lib/data'
import { useSession } from '../lib/session'
import { haptic, reducedMotion, useGo } from '../lib/native'
import { addDays, dayLetter } from '../lib/dates'
import { houseLevel } from '../lib/points'
import { errMsg } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { Mascot } from '../components/Mascot'
import { inflight } from './Register'

interface CelebState {
  key: string; taskName: string; points: number; featured: boolean
  prevStreak: number; lastDay: string | null; days: string[]
}

const UNDO_MS = 5 * 60 * 1000 - 10_000   // un margen bajo los 5 minutos del servidor

export function Celebrate() {
  const st = useLocation().state as CelebState | null
  const me = useMe()
  const go = useGo()
  const { today } = useToday()
  const { setUndo, undo } = useSession()
  const undoM = useUndo()
  const { data: housePts } = useHousePoints()
  const [phase, setPhase] = useState<'saving' | 'saved' | 'error' | 'undone'>('saving')
  const [err, setErr] = useState<string | null>(null)
  const [logId, setLogId] = useState<string | null>(null)
  const [points, setPoints] = useState(st?.points ?? 0)
  const shown = useCountUp(points)
  const [now, setNow] = useState(Date.now())

  // Fondo verde también en la barra de Safari mientras dura la celebración
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]')
    meta?.setAttribute('content', '#58CC02')
    return () => meta?.setAttribute('content', '#FFFFFF')
  }, [])

  useEffect(() => {
    if (!st) return
    const p = inflight.get(st.key)
    if (!p) { setPhase('saved'); return }
    p.then((log) => {
      inflight.delete(st.key)
      haptic()
      setLogId(log.id)
      setPoints(log.points)
      setPhase('saved')
      setUndo({ logId: log.id, points: log.points, taskName: log.task_name, expiresAt: Date.now() + UNDO_MS })
    }).catch((e) => { inflight.delete(st.key); setErr(errMsg(e)); setPhase('error') })
  }, [st, setUndo])

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])

  const streak = useMemo(() => {
    if (!st) return 0
    if (st.lastDay === today) return st.prevStreak
    if (st.lastDay === addDays(today, -1)) return st.prevStreak + 1
    return 1
  }, [st, today])

  const week = useMemo(() => {
    const set = new Set(st?.days ?? []); set.add(today)
    return Array.from({ length: 7 }, (_, i) => { const d = addDays(today, i - 6); return { d, on: set.has(d) } })
  }, [st, today])

  if (!st) return <Navigate to="/app" replace />

  const layers = houseLevel(housePts ?? 0).layers
  const undoLeft = undo && undo.logId === logId ? Math.max(0, Math.round((undo.expiresAt - now) / 1000)) : 0

  if (phase === 'error') {
    return (
      <main className="screen stack center gap-16" style={{ justifyContent: 'center' }}>
        <Mascot layers={2} width={110} />
        <h1 className="t-lg">No se guardó el registro</h1>
        <p className="t-body mute">{err}</p>
        <button type="button" className="btn" onClick={() => go('/registrar', { replace: true, kind: 'fade' })}>Intentar de nuevo</button>
      </main>
    )
  }

  if (phase === 'undone') {
    return (
      <main className="screen stack center gap-16" style={{ justifyContent: 'center' }}>
        <h1 className="t-lg">Registro deshecho</h1>
        <button type="button" className="btn" onClick={() => go('/app', { replace: true, kind: 'fade' })}>Volver</button>
      </main>
    )
  }

  return (
    <main className="ui" style={{ minHeight: '100dvh', background: 'var(--prim)', color: 'var(--prim-ink)', position: 'relative', overflow: 'hidden',
      display: 'flex', flexDirection: 'column', padding: 'calc(var(--sat) + 40px) calc(var(--sar) + 24px) calc(var(--sab) + 20px) calc(var(--sal) + 24px)' }}>
      <Burst />
      <div className="stack center" style={{ position: 'relative' }}>
        <div className="t-md">¡Bien hecho, {me?.name ?? ''}!</div>
        <div className="num pop-in" aria-live="polite" style={{ fontSize: 112, fontWeight: 900, lineHeight: 1, marginTop: 6 }}>+{shown}</div>
        <div className="t-lg" style={{ marginTop: -2 }}>{phase === 'saving' ? 'guardando…' : 'puntos ganados'}</div>
        <div style={{ marginTop: 18 }}><Mascot layers={layers} width={160} bounce /></div>
      </div>

      <div className="card rise-in" style={{ position: 'relative', marginTop: 16, padding: 14, borderColor: '#fff', boxShadow: '0 3px 0 var(--prim-d)', color: 'var(--ink)', ['--i' as string]: 4 }}>
        <div className="row gap-12">
          <Icon name="flame" size={34} color="var(--flame)" fill="var(--flame)" stroke={2} />
          <div className="grow">
            <div className="t-md">{streak === 1 ? 'Racha de 1 día' : `Racha de ${streak} días`}</div>
            <div className="row gap-6" style={{ marginTop: 8 }}>
              {week.map(({ d, on }) => (
                <div key={d} className="stack center gap-6" style={{ flex: 1 }}>
                  <div style={{ width: 30, height: 30, borderRadius: '50%', background: on ? 'var(--prim)' : '#fff',
                    border: `3px solid ${on ? 'var(--prim-d)' : 'var(--line)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {on && <Icon name="check" size={16} color="var(--prim-ink)" stroke={4} />}
                  </div>
                  <span className="t-cap" style={{ fontSize: 12 }}>{dayLetter(d)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="stack gap-12" style={{ marginTop: 'auto', paddingTop: 20, position: 'relative' }}>
        <button type="button" className="btn white block lg" onClick={() => { haptic(); go('/app', { replace: true, kind: 'fade' }) }}>Listo</button>
        {phase === 'saved' && logId && undoLeft > 0 && (
          <button type="button" disabled={undoM.isPending} onClick={async () => {
            haptic()
            try { await undoM.mutateAsync(logId); setUndo(null); setPhase('undone') }
            catch (e) { setErr(errMsg(e)) }
          }} style={{ alignSelf: 'center', background: 'var(--prim-ink)', color: '#fff', borderRadius: 999, padding: '10px 20px', minHeight: 44,
            fontWeight: 900, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon name="undo" size={20} color="#fff" /> Deshacer · {Math.floor(undoLeft / 60)}:{String(undoLeft % 60).padStart(2, '0')}
          </button>
        )}
      </div>
    </main>
  )
}

function useCountUp(target: number, ms = 700) {
  const [v, setV] = useState(reducedMotion() ? target : 0)
  const from = useRef(0)
  useEffect(() => {
    if (reducedMotion()) { setV(target); return }
    const start = performance.now(), a = from.current
    let raf = 0
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms)
      const e = 1 - Math.pow(1 - k, 3)
      setV(Math.round(a + (target - a) * e))
      if (k < 1) raf = requestAnimationFrame(step); else from.current = target
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return v
}

/** Estrellas que salen desde el centro. Solo transform y opacity. */
function Burst() {
  const stars = useMemo(() => Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2 + Math.random() * 0.4
    const r = 140 + Math.random() * 120
    return { x1: `${Math.cos(a) * r}px`, y1: `${Math.sin(a) * r - 60}px`, rot: `${Math.round(Math.random() * 180 - 90)}deg`,
      size: 18 + Math.round(Math.random() * 18), color: i % 3 ? '#FFFFFF' : '#FFC800', delay: Math.round(Math.random() * 160) }
  }), [])
  if (reducedMotion()) return null
  return (
    <div aria-hidden="true" style={{ position: 'absolute', left: '50%', top: 190, pointerEvents: 'none' }}>
      {stars.map((s, i) => (
        <div key={i} style={{ position: 'absolute', ['--x0' as string]: '0px', ['--x1' as string]: s.x1, ['--y1' as string]: s.y1, ['--rot' as string]: s.rot,
          animation: `float-up 1100ms var(--ease-out) ${s.delay}ms both` }}>
          <Icon name="star" size={s.size} color={s.color} fill={s.color} stroke={2} />
        </div>
      ))}
    </div>
  )
}
