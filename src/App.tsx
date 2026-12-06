import { lazy, Suspense } from 'react'
import { Navigate, Outlet, createBrowserRouter } from 'react-router-dom'
import { useSession } from './lib/session'
import { useDataSync } from './lib/data'
import { AppShell } from './components/AppShell'
import { ProfileSwitcher, SettingsSheet } from './components/ProfileSheets'
import { OfflineBadge, UpdatePrompt } from './components/Status'
import { Start, Splash } from './screens/Start'
// Solo se usan la primera vez en cada teléfono: se cargan bajo demanda.
const Setup = lazy(() => import('./screens/Setup').then((m) => ({ default: m.Setup })))
const Join = lazy(() => import('./screens/Join').then((m) => ({ default: m.Join })))
import { Pin } from './screens/Pin'
import { Ranking } from './screens/Ranking'
import { Casa } from './screens/Casa'
import { Mapa } from './screens/Mapa'
import { Register, TaskDetail } from './screens/Register'
import { Celebrate } from './screens/Celebrate'
import { Resumen } from './screens/Resumen'

function Root() {
  return (<><Suspense fallback={<Splash />}><Outlet /></Suspense><UpdatePrompt /><OfflineBadge /></>)
}

/** Pantallas que necesitan un perfil activo. */
function RequireProfile() {
  const { status, profileId } = useSession()
  if (status === 'loading') return <Splash />
  if (status !== 'joined' || !profileId) return <Navigate to="/" replace />
  return (<><DataSync /><Outlet /><ProfileSwitcher /><SettingsSheet /></>)
}

/** Carga única al abrir y tiempo real, para todas las pantallas con perfil. */
function DataSync() {
  useDataSync()
  return null
}

export const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      { path: '/', element: <Start /> },
      { path: '/bienvenida', element: <Setup /> },
      { path: '/vincular', element: <Join /> },
      { path: '/pin/:id', element: <Pin /> },
      {
        element: <RequireProfile />,
        children: [
          {
            path: '/app',
            element: <AppShell />,
            children: [
              { index: true, element: <Ranking /> },
              { path: 'casa', element: <Casa /> },
              { path: 'mapa', element: <Mapa /> },
            ],
          },
          { path: '/registrar', element: <Register /> },
          { path: '/registrar/:id', element: <TaskDetail /> },
          { path: '/celebrar', element: <Celebrate /> },
          { path: '/resumen', element: <Resumen /> },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
])
