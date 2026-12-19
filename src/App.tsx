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
const NuevoPerfil = lazy(() => import('./screens/NuevoPerfil').then((m) => ({ default: m.NuevoPerfil })))
const Join = lazy(() => import('./screens/Join').then((m) => ({ default: m.Join })))
import { Pin } from './screens/Pin'
import { Ranking } from './screens/Ranking'
import { Casa } from './screens/Casa'
import { Mapa } from './screens/Mapa'
import { Approve, Register, TaskDetail } from './screens/Register'
import { Celebrate } from './screens/Celebrate'
import { Resumen } from './screens/Resumen'
import { Insignias, Perfil, Premios } from './screens/Perfil'
// Administración: solo la usa quien administra, se carga bajo demanda.
const adm = <K extends string>(file: () => Promise<Record<K, React.ComponentType>>, name: K) =>
  lazy(() => file().then((m) => ({ default: m[name] })))
const tareas = () => import('./screens/admin/Tareas')
const catalogos = () => import('./screens/admin/Catalogos')
const personas = () => import('./screens/admin/Personas')
const packsFile = () => import('./screens/admin/Packs')
const RequireAdmin = adm(() => import('./screens/admin/common'), 'RequireAdmin')
const AdminHome = adm(tareas, 'AdminHome')
const AdminTasks = adm(tareas, 'AdminTasks')
const AdminCasa = adm(tareas, 'AdminCasa')
const AdminTaskEditor = adm(tareas, 'AdminTaskEditor')
const AdminZones = adm(catalogos, 'AdminZones')
const AdminRewards = adm(catalogos, 'AdminRewards')
const AdminFeatured = adm(catalogos, 'AdminFeatured')
const AdminProfiles = adm(personas, 'AdminProfiles')
const AdminProfileEditor = adm(personas, 'AdminProfileEditor')
const AdminLogs = adm(personas, 'AdminLogs')
const AdminDevices = adm(personas, 'AdminDevices')
const AdminPacks = adm(packsFile, 'AdminPacks')
const AdminPackEditor = adm(packsFile, 'AdminPackEditor')
const AdminCalibrate = adm(packsFile, 'AdminCalibrate')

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
      { path: '/nuevo-perfil', element: <NuevoPerfil /> },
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
          { path: '/registrar/:id/aprobar', element: <Approve /> },
          { path: '/celebrar', element: <Celebrate /> },
          { path: '/resumen', element: <Resumen /> },
          { path: '/perfil', element: <Perfil /> },
          { path: '/premios', element: <Premios /> },
          { path: '/insignias', element: <Insignias /> },
          {
            path: '/admin',
            element: <RequireAdmin />,
            children: [
              { index: true, element: <AdminHome /> },
              { path: 'tareas', element: <AdminTasks /> },
              { path: 'tareas/:id', element: <AdminTaskEditor /> },
              { path: 'packs', element: <AdminPacks /> },
              { path: 'packs/:id', element: <AdminPackEditor /> },
              { path: 'packs/:id/calibrar', element: <AdminCalibrate /> },
              { path: 'zonas', element: <AdminZones /> },
              { path: 'premios', element: <AdminRewards /> },
              { path: 'destacada', element: <AdminFeatured /> },
              { path: 'perfiles', element: <AdminProfiles /> },
              { path: 'perfiles/:id', element: <AdminProfileEditor /> },
              { path: 'registros', element: <AdminLogs /> },
              { path: 'telefonos', element: <AdminDevices /> },
              { path: 'casa', element: <AdminCasa /> },
            ],
          },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
])
