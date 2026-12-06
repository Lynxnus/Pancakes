import { useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Icon } from './Icon'
import { useUndo } from '../lib/data'
import { useSession } from '../lib/session'
import { haptic, scrollToTop, useGo, useScrollMemory } from '../lib/native'
import { errMsg } from '../lib/supabase'

const TABS = [
  { to: '/app', icon: 'trophy', label: 'Ranking' },
  { to: '/app/casa', icon: 'feed', label: 'Casa' },
  { to: '/app/mapa', icon: 'cal', label: 'Mapa' },
]

export function AppShell() {
  useScrollMemory()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const go = useGo()

  return (
    <>
      <Outlet />
      <UndoBar />
      <nav className="tabbar ui" aria-label="Secciones">
        <div className="tabs-inner row gap-6" style={{ width: '100%' }}>
          {TABS.map((t) => {
            const active = pathname === t.to
            return (
              <button key={t.to} type="button" className="tab" aria-current={active ? 'page' : undefined}
                onClick={() => {
                  if (active) scrollToTop()                 // tocar la pestaña activa vuelve arriba
                  else { haptic(); navigate(t.to, { replace: true }) }   // las pestañas no apilan historial
                }}>
                <Icon name={t.icon} size={26} stroke={2.8} />
                {t.label}
                <span className="bar" />
              </button>
            )
          })}
          <div className="grow" style={{ paddingLeft: 8 }}>
            <button type="button" className="btn block" style={{ marginBottom: 4 }}
              onClick={() => { haptic(); go('/registrar') }}>
              <Icon name="plus" size={22} stroke={3.2} /> Registrar
            </button>
          </div>
        </div>
      </nav>
    </>
  )
}

/** "Deshacer" visible durante los minutos que el servidor lo permite. */
function UndoBar() {
  const { undo, setUndo } = useSession()
  const undoM = useUndo()
  const [now, setNow] = useState(Date.now())
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!undo) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [undo])

  useEffect(() => { if (undo && undo.expiresAt <= now) setUndo(null) }, [undo, now, setUndo])
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 2600); return () => clearTimeout(t) }, [msg])

  if (msg) return <div className="toast" role="status"><span>{msg}</span></div>
  if (!undo || undo.expiresAt <= now) return null
  const left = Math.max(0, Math.round((undo.expiresAt - now) / 1000))
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  return (
    <div className="toast" role="status">
      <span className="num">+{undo.points} {undo.taskName}</span>
      <span className="num" style={{ flex: 'none', opacity: .75 }}>{mmss}</span>
      <button type="button" disabled={undoM.isPending} onClick={async () => {
        haptic()
        try { await undoM.mutateAsync(undo.logId); setMsg('Registro deshecho') }
        catch (e) { setMsg(errMsg(e)) }
        setUndo(null)
      }}>
        Deshacer
      </button>
    </div>
  )
}
