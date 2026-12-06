# CLAUDE.md — Pancakes (CLD Pancakes v1.3.2)

Contexto para continuar el desarrollo. Escrito al traspasar el proyecto desde un chat de Claude.
Leer completo antes del primer cambio. Detalles de puesta en marcha en `README.md`; plan de rendimiento en `docs/RENDIMIENTO.md`.

## Qué es

Plataforma familiar para registrar las tareas del hogar de **una sola casa** con puntos. Cada integrante tiene perfil, registra lo que hizo (con detalles: zona, sí/no, nota), suma puntos y compite en un ranking. Incluye feed con reacciones, racha, mascota que crece con los puntos de la casa, análisis (mapa de calor, estadísticas, historial, CSV) y resumen semanal.

### Premisas del producto (no romperlas)

- **No hay estados por tarea** (pendiente, asignada, vencida, completada) ni calendario de tareas por hacer ni asignaciones. Todo lo que figura es siempre posible; el sistema solo registra lo que la gente dice que hizo.
- **No hay verificación ni aprobación de registros.** Las personas siempre tienen incentivo para registrar.
- Los registros **guardan los puntos otorgados en ese momento**: cambiar el puntaje de una tarea no reescribe el historial.
- **Puntos totales** (definen el ranking) separados de **puntos disponibles** (se gastan en premios). Canjear nunca baja a nadie del ranking.
- Cuando algo no esté especificado: la opción más simple que respete estas premisas, y decirle al usuario qué se decidió. Si algo contradice las premisas, no se agrega.

## El usuario

- Escribe en español (Chile). **Toda la interfaz y toda la comunicación en español.** Sin emojis, sin formato excesivo.
- Quiere franqueza: señalar errores y alternativas reales, no complacencia (tampoco inventar problemas).
- Trabaja en **Windows**; la app se usa en **iPhone con Safari**, principalmente instalada en la pantalla de inicio. Varias personas pueden compartir un teléfono.
- Convención de nombres para carpetas/archivos principales que se entregan: `CLD [Proyecto] v[X].[Y]` (p. ej. `CLD Pancakes v1.4`). No aplica a archivos internos.
- Versión actual: **1.3.2** (`package.json`). Subir la versión en cada entrega (no borra la caché del teléfono; eso lo controla `CACHE_VERSION`).

## Despliegue y entorno (no cambiar sin preguntar)

- **Cloudflare (Workers con assets estáticos)** desde GitHub. El usuario creó `wrangler.jsonc` en el repo: **no reemplazarlo ni regenerarlo**. Debe contener `"assets": { "directory": "./dist", "not_found_handling": "single-page-application" }`. **No existe `public/_redirects`** (se eliminó a propósito; Cloudflare lo rechaza con esa regla). `public/_headers` sí se usa (caché de `sw.js` y `/assets`).
- Variables de build: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (clave pública). Local: `.env.local` (no se commitea).
- **Supabase**: proyecto en producción con datos reales de la familia. "Anonymous sign-ins" activado. Las migraciones las aplica **el usuario a mano en el SQL Editor**, en orden. Por eso:
  - Nunca editar una migración ya entregada; crear un archivo nuevo `supabase/migrations/AAAAMMDDhhmmss_nombre.sql`, idempotente si es posible (`create or replace`, `drop ... if exists`).
  - Al entregar, decir explícitamente qué SQL debe ejecutar y en qué orden respecto del deploy (normalmente: SQL primero, luego push).
  - No asumir que la CLI de Supabase está enlazada; si se quiere usar, pedirle al usuario `supabase link`.
- El Table Editor de Supabase entra como superusuario y se salta RLS. Ya hubo un incidente (borró al admin). Los triggers de `20261208000000_protecciones.sql` lo impiden ahora.

## Stack

React 19 + TypeScript (estricto) + Vite 8 (rolldown) + react-router-dom 7 (data router) + TanStack Query 5 (caché persistida en localStorage) + supabase-js 2 + vite-plugin-pwa (service worker con `registerType: 'prompt'`). Fuente Nunito local (`@fontsource`). Sin librerías de UI ni de gráficos: todo es propio.

Comandos: `npm run dev`, `npm run typecheck`, `npm run build`. `npm run icons` regenera íconos/splash (requiere `npm i -D sharp`).

## Estructura

```
supabase/migrations/
  20261205000000_init.sql          tablas, RLS, RPCs base, tiempo real
  20261206000000_rendimiento.sql   RLS con (select f()), profile_totals + triggers, home_snapshot, my_task_stats, índices
  20261207000000_analisis.sql      daily_activity, stats_range, weekly_summary, índice de historial
  20261208000000_protecciones.sql  no borrar último admin ni PIN en uso (también desde Table Editor)
tests/sql/                         pruebas de BD contra Postgres local (ver "Verificación")
src/lib/
  supabase.ts   cliente y errMsg()
  session.tsx   estado del dispositivo, perfil activo, cambio de perfil, deshacer
  data.ts       TODAS las consultas, mutaciones, snapshot y tiempo real
  native.ts     navegación con transiciones, háptica, teclado, scroll, onResume, store
  dates.ts      fechas 'YYYY-MM-DD' en zona horaria de la casa
  points.ts colors.ts csv.ts types.ts
src/components/ AppShell (pestañas + barra deshacer), Sheet, ProfileSheets (selector de perfil + ajustes), PinPad, TopBar, Icon, Mascot, Avatar, LogRow, Status (actualización, sin conexión, instalar)
src/screens/    Start (decide pantalla + "¿Quién eres?"), Setup, Join, Pin, Ranking, Casa, Mapa (4 vistas), Register (+TaskDetail), Celebrate, Resumen
```

## Modelo de acceso y seguridad (BD)

1. Cada teléfono inicia **sesión anónima** de Supabase Auth.
2. Se vincula a la casa con un **código de 8 caracteres** (`join_household`, hash bcrypt, 0,6 s por intento) o crea la casa la primera vez (`setup_household`, que también siembra zonas, tareas y premios de ejemplo).
3. La persona elige perfil: `enter_profile(perfil, pin)` guarda `devices.active_profile_id`. PIN de 4 dígitos con bcrypt en `profile_secret` (tabla sin políticas = ilegible por la API); 5 fallos bloquean 60 s. El admin siempre tiene PIN.
4. Funciones de acceso (SECURITY DEFINER): `is_device()`, `me()`, `is_admin()`, `house_today()`. **En políticas siempre envueltas: `(select is_device())`**, así Postgres las evalúa una vez por consulta (initplan), no por fila.
5. Escrituras sensibles solo por RPC: `register_log` (calcula puntos = tarea × destacada del día × multiplicador del perfil y guarda copia de nombre/ícono/puntos), `redeem_reward`, `set_profile_pin`, `regenerate_join_code`. INSERT directo a `logs`, `redemptions`, `devices` está revocado.
6. Deshacer: el autor puede borrar su registro durante 5 minutos (política `logs_undo`). El admin puede editar/borrar cualquier registro (políticas ya existen; falta UI).
7. Reacciones: solo a registros de otra persona.
8. `profile_totals` (total, logs, spent) se mantiene por triggers en `logs` y `redemptions`; ranking total, puntos disponibles y mascota lo leen sin recorrer `logs`.
9. Riesgos conocidos: quien abra la URL antes de crear la casa podría crearla (ya creada en producción); usuarios anónimos se acumulan en Auth (inofensivo); el plan gratis de Supabase pausa el proyecto tras 7 días sin uso.

Recuperación ante bloqueos (admin borrado, PIN olvidado, código perdido): sección "Recuperación" del README.

## Arquitectura de datos en el cliente (respetarla)

- **Arranque optimista**: `session.tsx` guarda el último estado en localStorage; si era `joined`, la app pinta al instante con la caché y revalida detrás. Errores transitorios no expulsan al usuario.
- **Carga única**: `home_snapshot(...)` trae casa, perfiles, tareas, zonas, ranking semana/mes, puntos, rachas, puntos de la casa, feed y estadísticas del perfil en una llamada, y `loadSnapshot()` siembra cada clave de React Query. Se llama al entrar, al cambiar de perfil y al volver a primer plano (`onResume`). Por eso las consultas usan `refetchOnMount: false` y `staleTime` 5 min por defecto.
- Excepción: pantallas fuera de `RequireProfile` (no hay `DataSync`) deben pedir fresco: `useProfiles(true)`. (El bug de v1.3 fue justamente una lista de perfiles vieja en "¿Quién eres?".)
- **Mutaciones optimistas**: `applyLog(qc, log, ±1, me)` es la única función que aplica un registro a feed, rankings (según rango de fechas de la clave), puntos, puntos de la casa y `myStats`. La usan registrar, deshacer y el tiempo real.
- **Tiempo real aplicado directo**: eventos INSERT/DELETE de `logs` y de `reactions` se aplican a la caché sin recargar. Eco propio ignorado con `ownIds` y el contador `registering`. Otras tablas invalidan claves (`INVALIDATE`). Vistas de análisis (`ANALYSIS`) se invalidan con debounce; solo se recargan las montadas. `logs` y `reactions` tienen `replica identity full` (el DELETE trae la fila completa).
- **Cambio de perfil instantáneo** (`switchProfile`): la UI cambia ya; `ready()` es una promesa que toda escritura debe esperar antes de llamar al servidor, para no escribir a nombre del perfil anterior.
- Caché persistida (vista previa al abrir) excluye `history` y `day`. Se invalida con `CACHE_VERSION` en `data.ts`, **no** con la versión de la app: subirla solo si cambia la forma de alguna consulta. `myStats` (conteos de tareas, últimas respuestas, días recientes) reemplaza bajar registros completos.
- Análisis: todo agregado en SQL; historial paginado por cursor `(created_at, id)` de a 30; exportación en bloques de 1.000. Filtros y vista de Mapa viven en la URL (`?v=&r=&m=&d=&p=&t=&desde=&hasta=`).

## Reglas de "sensación nativa" en Safari iOS

La meta acordada: que lo único que delate que es web sea la barra de Safari (y en modo instalado, nada).

- Navegar con `useGo()` / `useBack()` (View Transitions, `data-nav=push|pop|fade`). Las pestañas usan `navigate(..., { replace: true })` y no apilan historial; tocar la pestaña activa sube al inicio.
- Hojas inferiores: `useSheet(nombre)` (ligadas a `?sheet=` para que "volver" las cierre) + `<Sheet>`. **Nunca bloquear el scroll poniendo `position: fixed` en el body** (causaba la animación a saltos); solo `transform` y la curva `--ease-ios`.
- Animar solo `transform` y `opacity`. Barras con `scaleX`, no `width`. Listas con `rise-in` + `useEnterClass(clave)` (solo la primera vez).
- Inputs ≥ 16 px; PIN con teclado propio (`PinPad`); selects y fechas nativos (`<select>`, `<input type="date">` invisibles sobre un chip); CTA en `.cta-dock` + `useKeyboardInset()`.
- Nada de `alert()`/`confirm()`; confirmaciones en hojas. `haptic()` en toques importantes (truco del `<input switch>`, iOS 18+, experimental).
- Áreas seguras con `--sat/--sab/...`; alturas con `dvh`; objetivos táctiles ≥ 44 px; hover solo bajo `(hover: hover)`; `prefers-reduced-motion` respetado.
- Esqueletos solo cuando no hay nada en caché; nunca mostrar ceros falsos.
- Actualizaciones: aviso "Nueva versión lista" (no hay barra de URL para recargar).
- Solo modo claro por ahora. Push notifications: postergadas (decisión del usuario).

## Diseño (opción A "Desayuno plano", estilo Duolingo)

Tokens en `src/styles.css`: tinta `#3C3C3C`, primario verde `#58CC02`/`#3F9A00`, secundario `#1CB0F6`, acento `#FFC800`, botones 3D con sombra inferior (`.btn`, variantes `ghost blue gold danger white`), tarjetas `.card`, chips `.chip[aria-pressed]`, segmentado `.seg`, `.pill`. Texto oscuro sobre colores vivos (contraste).
Lienzo de diseño con todas las pantallas (incluidas las de fases 3 y 4): https://claude.ai/artifact/PYxi6BoLRxJVJnmTwjQz6n (página "Pantallas A"; P13–P15 perfil/premios/insignias, P16–P23 administración, P24 escritorio). Probablemente requiera que el usuario lo abra; si no hay acceso, pedirle capturas.
**Colores de perfil**: fallan separación para daltonismo (morado/celeste) y contraste; son identidad, no se cambian. Regla: **ningún dato depende solo del color** (iniciales, números, leyenda).

## Estado y próximos pasos

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Acceso, perfiles, registrar, celebración, deshacer, ranking, racha, mascota, feed, tiempo real | Hecha |
| 2 | Mapa de calor, estadísticas persona/tarea/zona, historial, CSV, resumen semanal | Hecha (v1.3) |
| 3 | Mi perfil, premios y canje, insignias | **Siguiente** |
| 4 | Panel de administración | Pendiente |

**Fase 3**
- *Mi perfil* (P13): avatar, racha, puntos totales vs disponibles (explicar la diferencia), insignias destacadas, botón canjear, cambiar PIN propio (`set_profile_pin` ya permite al propio perfil).
- *Premios* (P14): lista desde `rewards`; canjear con `redeem_reward` (ya existe y valida saldo con bloqueo); confirmación en hoja; deshabilitado con "Faltan N" si no alcanza. Falta en `data.ts`: `useRewards`, `useRedeem` (optimista sobre `points`), y `rewards` en `home_snapshot` o consulta propia. Considerar mostrar canjes recientes en el feed.
- *Insignias* (P15): logros como primera vez, 10 veces una tarea, semana completa (registró los 7 días), racha 7/30, primer premio, todas las zonas, 1.000 puntos. Recomendación: calcularlas en SQL (`my_badges()` o dentro de `my_task_stats`) en vez de bajar registros; derivadas, sin tabla, salvo que se quiera fecha de obtención.
- El usuario ya pidió antes (pendiente de su confirmación) adelantar parte del admin: crear perfiles y cambiar PIN desde la app, para no usar el Table Editor.

**Fase 4** (P16–P23): perfiles (crear, color, rol, PIN, multiplicador, archivar), tareas con ícono, puntaje y campos de detalle (zona / sí-no / nota, orden), catálogo de zonas, premios, tarea destacada del día con multiplicador (`household.featured_*`), edición y borrado de cualquier registro (las políticas ya lo permiten; los triggers mantienen los totales), lista y revocación de dispositivos, regenerar código (ya está en Ajustes). Versión de escritorio útil para el admin (P24).

**Pendientes de rendimiento** (`docs/RENDIMIENTO.md`): persister de caché en IndexedDB (localStorage es síncrono), aislar la cuenta regresiva de la celebración, recortar columnas, precarga en reposo, medición con `web-vitals`.

## Verificación (hacerla antes de cada entrega)

1. `npm run typecheck` y `npm run build` sin errores.
2. **BD**: `tests/sql/run.sh` contra un Postgres local vacío (Docker o instalación local; usa `PGHOST/PGPORT/PGUSER`). Aplica un stub de Supabase + todas las migraciones y corre las pruebas de acceso y protecciones. Esperado: todo "... ok", nunca "(bad)". Agregar pruebas nuevas como `tests/sql/30_*.sql` para cada función o política nueva, incluyendo un caso de "teléfono no vinculado no ve nada". Alternativa: `supabase start` (Docker) para un Supabase local completo.
3. **UI**: probar en Safari real del iPhone es lo único que confirma lo nativo. En CI/local, Playwright con **WebKit** es lo más cercano a Safari (mejor que Chromium). En el chat original se probó con Chromium y respuestas de Supabase simuladas (incluido un servidor falso del protocolo Realtime), sin errores de consola.
4. No tocar datos de producción para probar. Si hace falta, pedirle al usuario que lo haga o que cree un proyecto de pruebas.

## Cómo entregarle cambios al usuario

- Commits con mensajes en español; subir versión en `package.json`.
- Al terminar: qué cambió (breve), qué SQL ejecutar y en qué orden, qué revisar en el iPhone, y la siguiente decisión pendiente si la hay.
- Si un cambio requiere algo que solo el usuario puede hacer (SQL Editor, Cloudflare, Supabase Auth), decirlo explícitamente con pasos concretos.
