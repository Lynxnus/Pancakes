import { useEffect, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Icon } from './Icon'
import { isIOS, isStandalone, onResume, store } from '../lib/native'

/** Aviso de nueva versión. Sin barra de URL no hay forma de recargar: la app lo ofrece. */
export function UpdatePrompt() {
  const { needRefresh: [need, setNeed], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (!reg) return
      onResume(() => { void reg.update() })
      setInterval(() => { void reg.update() }, 60 * 60 * 1000)
    },
  })
  if (!need) return null
  return (
    <div className="toast top" role="status">
      <span>Nueva versión lista</span>
      <button type="button" onClick={() => { setNeed(false); void updateServiceWorker(true) }}>Actualizar</button>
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
