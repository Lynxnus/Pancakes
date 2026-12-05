import { Mascot } from '../components/Mascot'

/** Fase 2: mapa de calor, estadísticas por tarea y zona, historial y CSV. */
export function Mapa() {
  return (
    <main className="screen with-tabs ui" style={{ paddingTop: 0 }}>
      <div className="large-title"><h1>Mapa de ayuda</h1></div>
      <div className="stack center gap-12" style={{ paddingTop: 48 }}>
        <Mascot layers={3} width={110} />
        <p className="t-md">Llega en la próxima versión</p>
        <p className="t-body mute" style={{ maxWidth: 300, textAlign: 'center' }}>Calendario de calor, estadísticas por tarea y zona, historial y exportación.</p>
      </div>
    </main>
  )
}
