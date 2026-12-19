import { useEffect, useRef, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Icon } from './Icon'
import { isIOS, isStandalone, onResume, store } from '../lib/native'

/** Aviso de nueva versión. Sin barra de URL no hay forma de recargar: la app lo ofrece.
 *  En iOS instalada, la recarga que hace updateServiceWorker a veces no llega (no se dispara
 *  "controllerchange") y el aviso volvía a salir. Ahora: se activa la versión que espera, se
 *  recarga sí o sí, y si justo después vuelve a aparecer la misma espera, se aplica sola una vez. */
const ACCEPTED = 'updateAcceptedAt'
export function UpdatePrompt() {
  const reg = useRef<ServiceWorkerRegistration | null>(null)
  const { needRefresh: [need, setNeed] } = useRegisterSW({
    onRegisteredSW(_url, r) {
      if (!r) return
      reg.current = r
      onResume(() => { void r.update() })
      setInterval(() => { void r.update() }, 60 * 60 * 1000)
    },
  })
  const apply = (auto = false) => {
    setNeed(false)
    store.set(ACCEPTED, auto ? 0 : Date.now())
    const waiting = reg.current?.waiting
    let done = false
    const reload = () => { if (!done) { done = true; window.location.reload() } }
    navigator.serviceWorker?.addEventListener('controllerchange', reload, { once: true })
    waiting?.postMessage({ type: 'SKIP_WAITING' })
    setTimeout(reload, waiting ? 2500 : 0)
  }
  // Recién aceptada (menos de 2 min) y aún hay una versión esperando: aplicarla sin preguntar de nuevo.
  const recent = Date.now() - store.get<number>(ACCEPTED, 0) < 2 * 60 * 1000
  useEffect(() => {
    if (need && recent) apply(true)  // una sola vez: apply(true) borra la marca
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [need])
  if (!need || recent) return null
  return (
    <div className="toast top" role="status">
      <span>Nueva versión lista</span>
      <button type="button" onClick={() => apply()}>Actualizar</button>
    </div>
  )
}

export function OfflineBadge() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  if (online) return null
  return <div className="toast top" role="status"><span>Sin conexión: mostrando lo último guardado</span></div>
}

/** Invitación a instalar: solo en Safari de iOS y fuera del modo app. */
export function InstallBanner() {
  const [hidden, setHidden] = useState(() => store.get('installDismissed', false))
  if (hidden || isStandalone() || !isIOS()) return null
  return (
    <div className="card rise-in" style={{ padding: '12px 14px', display: 'flex', gap: 12, alignItems: 'center', background: '#DDF4FF', borderColor: 'var(--sec)', boxShadow: '0 3px 0 var(--sec)' }}>
      <div style={{ flex: 'none', width: 40, height: 40, borderRadius: 12, background: 'var(--sec)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="share" size={22} color="var(--sec-ink)" />
      </div>
      <div className="grow">
        <div className="t-sm">Instala Pancakes</div>
        <div className="t-cap" style={{ color: 'var(--sec-ink)' }}>Toca Compartir y luego "Agregar a inicio" para usarla a pantalla completa.</div>
      </div>
      <button type="button" aria-label="Cerrar" style={{ padding: 8 }} onClick={() => { store.set('installDismissed', true); setHidden(true) }}>
        <Icon name="close" size={20} color="var(--sec-ink)" />
      </button>
    </div>
  )
}
