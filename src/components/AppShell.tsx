import { useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Icon } from './Icon'
import { Avatar } from './Avatar'
import { Sheet, useSheet } from './Sheet'
import { useMe, useRealtime, useUndo } from '../lib/data'
import { useSession } from '../lib/session'
import { haptic, scrollToTop, useGo, useScrollMemory } from '../lib/native'
import { errMsg, supabase } from '../lib/supabase'

const TABS = [
  { to: '/app', icon: 'trophy', label: 'Ranking' },
  { to: '/app/casa', icon: 'feed', label: 'Casa' },
  { to: '/app/mapa', icon: 'cal', label: 'Mapa' },
]

export function AppShell() {
  useRealtime()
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
      <SettingsSheet />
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

function SettingsSheet() {
  const sheet = useSheet('ajustes')
  const me = useMe()
  const { remember, setRemember, leaveProfile } = useSession()
  const go = useGo()
  const [code, setCode] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <Sheet open={sheet.open} onClose={sheet.hide} label="Ajustes">
      <div className="stack gap-16">
        {me && (
          <div className="row gap-12">
            <Avatar name={me.name} color={me.color} size={56} />
            <div className="grow">
              <div className="t-lg">{me.name}</div>
              <div className="t-cap">{me.role === 'admin' ? 'Administrador' : 'Miembro'}</div>
            </div>
          </div>
        )}

        <label className="card row gap-12" style={{ padding: '12px 14px', minHeight: 56 }}>
          <span className="grow t-sm">Recordar mi perfil en este teléfono</span>
          <input type="checkbox" {...{ switch: '' }} checked={remember} onChange={(e) => setRemember(e.target.checked)}
            style={{ appearance: 'auto', width: 52, height: 32 }} />
        </label>

        {me?.role === 'admin' && (
          <div className="card stack gap-10" style={{ padding: 14 }}>
            <div className="t-sm">Vincular otro teléfono</div>
            <p className="t-cap">El código anterior deja de servir al crear uno nuevo. Los teléfonos ya vinculados siguen funcionando.</p>
            {code
              ? <div className="t-xl num selectable" style={{ letterSpacing: 4, textAlign: 'center' }}>{code}</div>
              : <button type="button" className="btn ghost sm plain" disabled={busy} onClick={async () => {
                  setBusy(true); setErr(null)
                  const { data, error } = await supabase.rpc('regenerate_join_code', { p_revoke_others: false })
                  setBusy(false)
                  if (error) setErr(errMsg(error)); else setCode(data as string)
                }}><Icon name="key" size={20} /> Crear código</button>}
            {err && <p className="t-cap" style={{ color: 'var(--red)' }}>{err}</p>}
          </div>
        )}

        <button type="button" className="btn ghost block plain" onClick={() => location.reload()}>
          <Icon name="refresh" size={20} /> Recargar la app
        </button>
        <button type="button" className="btn blue block" onClick={async () => {
          await leaveProfile()
          go('/', { replace: true, kind: 'fade' })
        }}>
          Cambiar de perfil
        </button>
        <p className="t-cap" style={{ textAlign: 'center' }}>Pancakes {__APP_VERSION__}</p>
      </div>
    </Sheet>
  )
}
