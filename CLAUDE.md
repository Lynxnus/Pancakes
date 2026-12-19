# CLAUDE.md — Pancakes (CLD Pancakes v1.9)

Contexto para continuar el desarrollo. Escrito al traspasar el proyecto desde un chat de Claude.
Leer completo antes del primer cambio. Detalles de puesta en marcha en `README.md`; plan de rendimiento en `docs/RENDIMIENTO.md`.

## Qué es

Plataforma familiar para registrar las tareas del hogar de **una sola casa** con puntos. Cada integrante tiene perfil, registra lo que hizo (con detalles: zona, sí/no, nota), suma puntos y compite en un ranking. Incluye feed con reacciones, racha, mascota que crece con los puntos de la casa, análisis (mapa de calor, estadísticas, historial, CSV), resumen semanal, perfil con premios e insignias, y panel de administración.

### Premisas del producto (no romperlas)

- **No hay estados por tarea** (pendiente, asignada, vencida, completada) ni calendario de tareas por hacer ni asignaciones. Todo lo que figura es siempre posible; el sistema solo registra lo que la gente dice que hizo.
- **Aprobación opcional (v1.6, pedida por el usuario):** si el admin activa `household.approval_required`, un registro solo se guarda cuando OTRA persona escribe su PIN en el teléfono (sin elegir usuario; el servidor busca de quién es). No hay pendientes, rechazo ni cola: se aprueba en el momento o no se guarda. Desactivada, todo funciona como antes.
- Los registros **guardan los puntos otorgados en ese momento**: cambiar el puntaje de una tarea no reescribe el historial.
- **Puntos totales** (definen el ranking) separados de **puntos disponibles** (se gastan en premios). Canjear nunca baja a nadie del ranking.
- Cuando algo no esté especificado: la opción más simple que respete estas premisas, y decirle al usuario qué se decidió. Si algo contradice las premisas, no se agrega.

## El usuario

- Escribe en español (Chile). **Toda la interfaz y toda la comunicación en español.** Sin emojis, sin formato excesivo.
- Quiere franqueza: señalar errores y alternativas reales, no complacencia (tampoco inventar problemas).
- Trabaja en **Windows**; la app se usa en **iPhone con Safari**, principalmente instalada en la pantalla de inicio. Varias personas pueden compartir un teléfono.
- Convención de nombres para carpetas/archivos principales que se entregan: `CLD [Proyecto] v[X].[Y]` (p. ej. `CLD Pancakes v1.9`). No aplica a archivos internos.
- Versión actual: **1.9.0** (`package.json`). Subir la versión en cada entrega (no borra la caché del teléfono; eso lo controla `CACHE_VERSION`).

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
  20261209000000_perfil_admin.sql  create_profile, save_task, set_sort_order, my_badges, guarda de INSERT en profiles, rewards en home_snapshot
  20261213000000_admin_escritorio.sql  v1.8: admin_overview() (usos de tareas 30 días, registros por zona, teléfonos sin PIN por perfil)
  20261212000000_perfil_confiable.sql  v1.7: device_trust (PIN una vez por teléfono), enter_profile devuelve 'need_pin', forget_profile_here, trigger que revoca al cambiar PIN
  20261211000000_aprobacion.sql    v1.6: approval_required, logs.approved_by, register_approved (PIN ajeno, 5 fallos = 60 s por teléfono), insert_log_core privado
  20261210000000_perfiles_factores.sql  v1.5: cualquier teléfono crea miembros (x1); preguntas 'choice' con puntos y yes_points; register_log suma esos extras
  20261214000000_cantidades.sql    v1.9: packs, pack_items, task_packs, logs.quantities, pack_effort, insert_log_core/register_log/register_approved con cantidades, save_pack, save_task con packs y emoji, íconos antiguos -> emoji, packs en home_snapshot
tests/sql/                         pruebas de BD contra Postgres local (ver "Verificación")
src/lib/
  supabase.ts   cliente y errMsg()
  session.tsx   estado del dispositivo, perfil activo, cambio de perfil, deshacer
  data.ts       TODAS las consultas, mutaciones, snapshot y tiempo real
  native.ts     navegación con transiciones, háptica, teclado, scroll, onResume, store
  dates.ts      fechas 'YYYY-MM-DD' en zona horaria de la casa
  points.ts     fórmula de puntos (réplica exacta del servidor: breakdown, predictPoints, pointsRange)
  packs.ts      textos y utilidades de packs (plural, qtyText, curvas, scaleOf, ejemplos)
  calibrate.ts  calibración por comparación (sondas por bisección + mínimos cuadrados)
  emoji.ts      diccionario de palabras clave -> emoji, sugerencias, toEmoji (nombres antiguos)
  colors.ts csv.ts types.ts
src/components/ AppShell (pestañas + barra deshacer), Sheet, ProfileSheets (selector de perfil + ajustes), PinPad, PinFlow (PIN nuevo x2, con verificación del actual), Kit (useFlash, ConfirmSheet, Stepper, MoveButtons, Archived), TopBar, Icon (TaskTile con emoji, UiTile con ícono dibujado), EmojiPicker, Keypad (teclado de puntos), Qty (contador y slider), Mascot, Avatar, LogRow, Status
src/screens/    Start (decide pantalla + "¿Quién eres?"), Setup, Join, Pin, Ranking, Casa, Mapa (4 vistas), Register (+TaskDetail), Celebrate, Resumen, Perfil (Perfil, Premios, Insignias)
src/screens/admin/ common (RequireAdmin con PIN por sesión, AdminScreen, useSortable), Tareas (panel, lista), Editor (editor de tareas por pasos y subpantallas), Packs (packs, ítems, impacto, calibración), Catalogos (zonas, premios y canjes, destacada), Personas (perfiles, registros, teléfonos). Carga diferida.
```

## Modelo de acceso y seguridad (BD)

1. Cada teléfono inicia **sesión anónima** de Supabase Auth.
2. Se vincula a la casa con un **código de 8 caracteres** (`join_household`, hash bcrypt, 0,6 s por intento) o crea la casa la primera vez (`setup_household`, que también siembra zonas, tareas y premios de ejemplo).
3. La persona elige perfil: `enter_profile(perfil, pin)` guarda `devices.active_profile_id`. Desde v1.7 el PIN se pide una vez por teléfono (`device_trust`); sin PIN ni confianza devuelve `need_pin` sin contar fallo; cambiar el PIN revoca la confianza de los otros teléfonos. PIN de 4 dígitos con bcrypt en `profile_secret` (tabla sin políticas = ilegible por la API); 5 fallos bloquean 60 s. El admin siempre tiene PIN.
4. Funciones de acceso (SECURITY DEFINER): `is_device()`, `me()`, `is_admin()`, `house_today()`. **En políticas siempre envueltas: `(select is_device())`**, así Postgres las evalúa una vez por consulta (initplan), no por fila.
5. Escrituras sensibles solo por RPC: `register_log` (calcula puntos = (base + Σ escala × esfuerzo del pack + extras) × destacada del día × multiplicador del perfil y guarda copia de nombre/emoji/puntos/cantidades), `redeem_reward`, `set_profile_pin`, `regenerate_join_code`. INSERT directo a `logs`, `redemptions`, `devices` está revocado.
6. Deshacer: el autor puede borrar su registro durante 5 minutos (política `logs_undo`). El admin edita (puntos, zona) o borra cualquier registro desde Administración > Registros.
7. Reacciones: solo a registros de otra persona.
8. `profile_totals` (total, logs, spent) se mantiene por triggers en `logs` y `redemptions`; ranking total, puntos disponibles y mascota lo leen sin recorrer `logs`.
8b. Administración (v1.4): catálogos y `household` se escriben directo con RLS (`is_admin()`); lo que debe ser atómico va por RPC: `create_profile` (perfil + PIN), `save_task` (tarea + detalles; máx. una zona y una nota; el tipo de un detalle existente no cambia), `set_sort_order` (lista blanca de tablas). `guard_profiles_insert` (SECURITY INVOKER a propósito) impide que un INSERT directo por la API marque `has_pin` o cree un admin; desde funciones SECURITY DEFINER y el Table Editor sí se permite. Nada se borra en catálogos: se archiva.
9. Riesgos conocidos: quien abra la URL antes de crear la casa podría crearla (ya creada en producción); usuarios anónimos se acumulan en Auth (inofensivo); el plan gratis de Supabase pausa el proyecto tras 7 días sin uso.

Recuperación ante bloqueos (admin borrado, PIN olvidado, código perdido): sección "Recuperación" del README.

## Arquitectura de datos en el cliente (respetarla)

- **Arranque optimista**: `session.tsx` guarda el último estado en localStorage; si era `joined`, la app pinta al instante con la caché y revalida detrás. Errores transitorios no expulsan al usuario.
- **Carga única**: `home_snapshot(...)` trae casa, perfiles, tareas, zonas, ranking semana/mes, puntos, rachas, puntos de la casa, feed y estadísticas del perfil en una llamada, y `loadSnapshot()` siembra cada clave de React Query. Se llama al entrar, al cambiar de perfil y al volver a primer plano (`onResume`). Por eso las consultas usan `refetchOnMount: false` y `staleTime` 5 min por defecto.
- Excepción: pantallas fuera de `RequireProfile` (no hay `DataSync`) deben pedir fresco: `useProfiles(true)`. (El bug de v1.3 fue justamente una lista de perfiles vieja en "¿Quién eres?".)
- **Mutaciones optimistas**: `applyLog(qc, log, ±1, me)` es la única función que aplica un registro a feed, rankings (según rango de fechas de la clave), puntos, puntos de la casa y `myStats`. La usan registrar, deshacer y el tiempo real.
- **Tiempo real aplicado directo**: eventos INSERT/DELETE de `logs` y de `reactions` se aplican a la caché sin recargar. Eco propio ignorado con `ownIds` y el contador `registering`. Otras tablas invalidan claves (`INVALIDATE`). Vistas de análisis (`ANALYSIS`) se invalidan con debounce; solo se recargan las montadas. `logs` y `reactions` tienen `replica identity full` (el DELETE trae la fila completa).
- **Cambio de perfil instantáneo** (`switchProfile`): la UI cambia ya; `ready()` es una promesa que toda escritura debe esperar antes de llamar al servidor, para no escribir a nombre del perfil anterior.
- `useAdmin()` ejecuta un cambio de administración y luego recarga el snapshot e invalida `['admin', ...]`. `useAdminLog()` edita/borra registros; al borrar marca el id en `ownIds` para no descontarlo dos veces cuando llega el DELETE por tiempo real.
- `PinPad` lee `check`/`onOk` desde una ref: la verificación corre una sola vez por PIN aunque el padre se redibuje (antes de v1.4 podía repetirse y, con `PinFlow`, guardar dos veces y retroceder de más).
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
| 3 | Mi perfil, premios y canje, insignias | Hecha (v1.4) |
| 4 | Panel de administración | Hecha (v1.4) |

**Decisiones v1.9 (cantidades, packs, emojis)**
- Diseño en el lienzo https://claude.ai/artifact/D6jTvbFtCq5SJDnFDmFv9y (páginas "Editor de tareas" y "v1.9 Cantidades, packs y emojis").
- Fórmula (insert_log_core, replicada en `predictPoints`): valor = base + Σ_packs escala × Σ(peso × cantidad^curva) + extras de Sí/No y opciones (no escalados); mínimo 1; luego × destacada × multiplicador y se redondea. Todo en float8; el cliente redondea como Postgres (`pgRound`, 15 cifras). Orden de suma fijo: `standard desc, sort_order, id`. Cantidades: enteros recortados a 0..máximo; solo cuentan ítems vigentes y no excluidos.
- Tarea "simple" o "por cantidades" se deriva de si tiene `task_packs` (no hay bandera). Con packs la base puede ser 0; todo en 0 sin base ni extras -> "Indica al menos una cantidad".
- Pesos y curvas son del pack; la tarea puede ajustar el peso de un ítem (`item_weights`) y excluir ítems (`excluded_items`). Escala por tarea: con ancla (ejemplo + puntos) la calcula el servidor y `refresh_anchored_scales` la recalcula al cambiar el pack (el ejemplo conserva sus puntos); o un número fijo.
- Calibración en el cliente (`calibrate.ts`): sondas de ítem contra estándar (dos niveles) y "N de una vez vs 2 × m" para la curva, por bisección con cantidades enteras; ajuste conjunto de ln w y c por mínimos cuadrados con atracción débil a los valores actuales; residuo > ln 1,5 = contradicción. Aplicar = `save_pack` con `calibrated`.
- Emojis solo en tareas (premios y zonas sin cambios). Logs antiguos conservan el nombre del ícono; `toEmoji` lo traduce al mostrar. `CACHE_VERSION` no se subió: el cliente tolera cachés sin `task_packs` ni `packs`.
- Editor de tareas: resumen + subpantallas con `?vista=` (en escritorio, pila local dentro del panel). Al crear un pack desde el editor, el borrador se guarda en memoria (`stash`) y el pack nuevo se agrega solo al volver.
- Tarea rápida desde Registrar solo para admin (sin pedir el PIN de administración: el perfil ya está desbloqueado en ese teléfono; el servidor igual valida `is_admin()`).
- Aviso de actualización: al aceptar se fuerza la recarga si `controllerchange` no llega (iOS instalado) y, si el aviso reaparece dentro de 2 minutos, se aplica solo una vez. Sin verificar en un iPhone real.

**Decisiones v1.8 (administración en escritorio)**
- Diseño en el lienzo https://claude.ai/artifact/A2uCMCKGAKzqWznXobEvGW. `useWide()` (≥1024 px) en `admin/common.tsx`: `AdminScreen` dibuja barra lateral + contenido ancho; en el teléfono todo sigue igual.
- Tareas: tabla con búsqueda, filtro activas/archivadas, puntos editables en la fila (se guardan al salir del campo) y el editor (`TaskForm embedded`) al costado, con rango de puntos posible. Perfiles: rol y multiplicador en la fila. Registros: selección múltiple (eliminar o cambiar zona), columna "Aprobó", exportar CSV. Premios: quién puede canjear hoy. Zonas: registros por zona. Nueva pantalla `/admin/casa` (nombre, zona horaria, aprobación).
- Atajos solo en escritorio (`useShortcut`): N nueva, / buscar, Ctrl+S guardar.

**Decisiones v1.7**
- "Tu perfil" = perfil ya desbloqueado con PIN en este teléfono (el servidor no sabe quién sostiene el teléfono). Pista local `pk.trusted` (session.tsx) para no mostrar el teclado; decide el servidor. Ajustes: "Pedir mi PIN en este teléfono". Administración y aprobación siguen pidiendo PIN.
- Cambio de perfil animado: `withTransition('profile', …)` (la pantalla se aleja y la nueva llega con escala + opacidad). En el selector, primero baja la hoja y luego cambia.

**Decisiones v1.6**
- Flujo: TaskDetail muestra "Solicitar aprobación" → `/registrar/:id/aprobar` (resumen + "Aprobar" → hoja con PinPad). Las respuestas viven en `drafts` (Register.tsx) para sobrevivir al ir y volver.
- `useRegisterApproved` NO es optimista: aplica el registro a la caché solo cuando el servidor confirma (un PIN malo no debe mostrar puntos).
- El PIN propio nunca aprueba. Perfiles sin PIN no pueden aprobar. Con aprobación activa, `register_log` se niega.
- `approved_by` se guarda pero aún no se muestra en el feed.
- Navegar con `useGo` a una pantalla nueva fuera de /app la abre arriba (antes heredaba el desplazamiento: la celebración salía cortada arriba).
- `syncScrollLock` (Sheet.tsx): el bloqueo de desplazamiento solo se aplica si hay una hoja presente y se recalcula al navegar.

**Decisiones v1.5**
- Crear perfil sin administrar: `/nuevo-perfil` (desde "¿Quién eres?" y el selector). Siempre miembro x1; rol y multiplicador los cambia el admin.
- Puntaje por respuestas: base = puntos de la tarea + extra de "Sí" + puntos de la opción elegida (mínimo 1); luego × destacada × multiplicador. `base_points` guarda la base ajustada. `predictPoints` replica la regla.
- Bloqueo de scroll de hojas: contador global en `Sheet.tsx` (antes, dos hojas solapadas dejaban `overflow: hidden` pegado y la pantalla siguiente no deslizaba).

**Pendientes y decisiones abiertas tras v1.4**
- Canjes en el feed de Casa: no se agregaron (el feed y `applyLog` son solo de registros). Hoy se ven en Premios (los propios) y en Administración > Premios (todos).
- Insignias sin fecha de obtención (derivadas). Si se quiere "conseguida el…", hace falta una tabla y un trigger.
- Editar un registro no cambia `answers` (solo `zone_id` y `points`); las estadísticas usan `zone_id`.
- Escritorio (P24): solo el panel de administración se ensancha (`.screen.wide`); el resto sigue en 640 px.
- Push notifications: postergadas (decisión del usuario).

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
