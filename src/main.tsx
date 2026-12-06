import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { QueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import { router } from './App'
import { CACHE_VERSION } from './lib/data'
import { SessionProvider } from './lib/session'
import { ErrorBoundary } from './components/ErrorBoundary'
import { SUPABASE_URL } from './lib/supabase'
import { requestPersistentStorage } from './lib/native'
import './styles.css'

// Conexión anticipada a Supabase
if (SUPABASE_URL) {
  const l = document.createElement('link'); l.rel = 'preconnect'; l.href = SUPABASE_URL; l.crossOrigin = ''
  document.head.appendChild(l)
}

// Caché persistente: la app abre al instante con los últimos datos y se actualiza detrás.
const queryClient = new QueryClient({
  defaultOptions: {
    // Los datos se refrescan con home_snapshot() al abrir/volver y por tiempo real: las pantallas no recargan al montarse.
    queries: { gcTime: 1000 * 60 * 60 * 24 * 7, staleTime: 5 * 60_000, refetchOnMount: false, retry: 2, refetchOnWindowFocus: false, networkMode: 'offlineFirst' },
    mutations: { networkMode: 'online' },
  },
})
const persister = createSyncStoragePersister({ storage: window.localStorage, key: 'pk.cache', throttleTime: 3000 })

void requestPersistentStorage()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <PersistQueryClientProvider client={queryClient}
        persistOptions={{
          persister, maxAge: 1000 * 60 * 60 * 24 * 7, buster: CACHE_VERSION,
          // Historial y detalle de días no se guardan: pueden ser grandes y se piden al abrirlos.
          dehydrateOptions: { shouldDehydrateQuery: (q) => q.state.status === 'success' && !['history', 'day'].includes(String(q.queryKey[0])) },
        }}>
        <SessionProvider>
          <RouterProvider router={router} />
        </SessionProvider>
      </PersistQueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
)
