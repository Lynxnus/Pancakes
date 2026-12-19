# CLD Pancakes v1.4

Plataforma familiar para registrar las tareas del hogar con puntos. React + TypeScript + Vite, Supabase (Postgres + tiempo real), pensada para sentirse nativa en Safari de iPhone,

## Estado: las 4 fases hechas (v1.4)

v1.4 (fases 3 y 4): Mi perfil (racha, puntos totales y disponibles, insignias, cambiar el PIN propio), premios con canje, 12 insignias calculadas en el servidor y panel de administración (tareas con sus detalles, zonas, premios y canjes, tarea destacada, perfiles con PIN y multiplicador, edición y borrado de registros, teléfonos vinculados y código). Migración `20261209000000_perfil_admin.sql`.

v1.5: cualquier persona crea su perfil desde "¿Quién eres?" o el selector (como miembro x1); las tareas pueden tener preguntas con opciones que suman o restan puntos y puntos extra por responder "Sí"; corregido el bloqueo de desplazamiento tras cerrar hojas. Migración `20261210000000_perfiles_factores.sql`.

v1.6: aprobación de registros opcional (Administración > Aprobación de registros): para registrar, otra persona escribe su PIN. Las pantallas nuevas abren arriba y el bloqueo de desplazamiento ya no puede quedar pegado. Migración `20261211000000_aprobacion.sql`.

v1.7: el PIN de un perfil se pide solo la primera vez en cada teléfono (se puede volver a exigir desde Ajustes; cambiar el PIN lo exige en los demás teléfonos) y el cambio de perfil tiene animación. Migración `20261212000000_perfil_confiable.sql`.

v1.8: administración pensada para escritorio (barra lateral, tablas editables, editor al costado, selección múltiple de registros, casa y aprobación en una pantalla, atajos de teclado). Migración `20261213000000_admin_escritorio.sql`.

v1.9: puntaje por cantidades con packs reutilizables (ítems con peso, curvatura, máximo y contador o slider; escala por tarea con un ejemplo o un número; calibración comparando parejas), emojis en las tareas con sugerencias según el nombre, editor de tareas por pasos, tarea rápida desde Registrar (admin) y arreglo del aviso de actualización que reaparecía. Migración `20261214000000_cantidades.sql`.

v1.3 (fase 2): pestaña Mapa con mapa de calor y detalle por día, estadísticas por persona, tarea y zona (7/30/90 días), historial filtrable con scroll infinito, exportar CSV para Excel, resumen semanal desde Casa. Migración `20261207000000_analisis.sql`.


v1.2: migración de rendimiento (`20261206000000_rendimiento.sql`), carga única al abrir, tiempo real aplicado directo en pantalla, deshacer instantáneo, estadísticas livianas del perfil.


v1.1: hojas fluidas, cambio rápido de perfil desde el avatar (todas las pestañas y Registrar), arranque instantáneo desde caché, registro optimista, esqueletos de carga, cambio de día a medianoche. Ver `docs/RENDIMIENTO.md`.

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Esquema completo y RLS, armazón nativo (PWA), primer uso, vincular teléfono, perfiles, PIN, registrar con detalles, celebración, deshacer, ranking semana/mes/total, racha, mascota, feed con reacciones, tiempo real | Hecha |
| 2 | Mapa de calor, estadísticas por persona/tarea/zona, historial filtrable, resumen semanal, exportar CSV | Hecha (v1.3) |
| 3 | Mi perfil, premios y canje, insignias | Hecha (v1.4) |
| 4 | Panel de administración: perfiles, tareas y campos, zonas, premios, tarea destacada, edición de registros, teléfonos | Hecha (v1.4) |

Al crear la casa se cargan 5 zonas, 7 tareas y 3 premios de ejemplo; desde v1.4 todo se edita en la app (Mi perfil > Administración). El Table Editor de Supabase queda solo para recuperación.

## Puesta en marcha

### 1. Supabase
1. Crea un proyecto en supabase.com (región São Paulo, la más cercana a Chile).
2. Authentication > Sign In / Providers: activa **Allow anonymous sign-ins**. Cada teléfono entra como usuario anónimo y luego se vincula a la casa con un código.
3. SQL Editor: pega y ejecuta, en orden, cada archivo de `supabase/migrations/` (`20261205000000_init.sql`, `20261206000000_rendimiento.sql`, `20261207000000_analisis.sql`, `20261208000000_protecciones.sql`, `20261209000000_perfil_admin.sql`, `20261210000000_perfiles_factores.sql`, `20261211000000_aprobacion.sql`, `20261212000000_perfil_confiable.sql`, `20261213000000_admin_escritorio.sql`, `20261214000000_cantidades.sql`).
   Con la CLI: `supabase link --project-ref TU_REF` y luego `supabase db push`.
4. Project Settings > API: copia la URL y la clave pública (anon / publishable). Nunca uses la `service_role` en la app.

### 2. Local (Windows)
```
npm install
copy .env.example .env.local      (y completa los dos valores)
npm run dev
```
Abre http://localhost:5173 en el computador. Las funciones de app instalada (service worker, pantalla completa) no se pueden probar así en el iPhone: necesitan HTTPS.

### 3. Publicar en Cloudflare (necesario para probar en el iPhone)
El repositorio tiene un `wrangler.jsonc` propio (no viene en estos zip; no lo reemplaces). Debe incluir:
```jsonc
"assets": {
  "directory": "./dist",
  "not_found_handling": "single-page-application"
}
```
Esa línea hace lo que antes hacía `public/_redirects`: que abrir o recargar una ruta como `/app/casa` devuelva la app.
- Comando de build: `npm run build`
- Variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` como **variables de build** (Vite las incrusta al compilar).
- `public/_headers` define la caché de `sw.js` y de `/assets`; Cloudflare lo respeta.

### 4. En cada iPhone
1. Abre la URL en Safari > Compartir > **Agregar a inicio** (con "Abrir como app web" activado).
2. Abre Pancakes **desde el ícono** y recién ahí vincula el teléfono. La app instalada guarda sus datos aparte de Safari: si vinculas en Safari y luego instalas, te pedirá el código de nuevo.
3. El primer teléfono crea la casa y recibe el código. Los demás lo ingresan. Ajustes (tocar tu avatar) permite crear un código nuevo.

## Modelo de acceso y seguridad

- **Dispositivo**: sesión anónima de Supabase Auth. Sin vincular no ve ni escribe nada (verificado con pruebas de RLS).
- **Vinculación**: `join_household(código)`. El código se guarda con hash bcrypt y cada intento tarda 0,6 s.
- **Perfil activo**: `enter_profile(perfil, pin)` lo guarda en `devices.active_profile_id`. Las políticas RLS usan `me()` e `is_admin()` a partir de ahí. El PIN se verifica en el servidor (bcrypt); 5 errores bloquean ese perfil 60 s. El administrador siempre tiene PIN.
- **Registros**: solo se crean con `register_log` (o `register_approved`), que calcula los puntos ((base + Σ escala × Σ peso × cantidad^curva + extras de respuestas) × destacada del día × multiplicador del perfil, mínimo 1) y guarda una copia del nombre, emoji, puntos y cantidades. Cambiar el puntaje de una tarea no reescribe el historial.
- **Deshacer**: el autor puede borrar su registro durante 5 minutos (regla en RLS). El admin puede editar o borrar cualquiera.
- **Puntos totales vs disponibles**: el ranking usa la suma de registros; los canjes restan solo de los disponibles.
- **Riesgo conocido**: quien abra la URL antes de que crees la casa podría crearla. Crea la casa apenas publiques. Para más adelante: CAPTCHA en Supabase para las sesiones anónimas.

## Lo nativo que ya está (de la lista acordada)

Manifest standalone, metas de Apple, ícono sin transparencia, pantallas de arranque para 9 tamaños de iPhone, primer pintado sin destello, banner de instalación solo en Safari iOS fuera del modo app, áreas seguras, `dvh`, inputs de 16 px, teclado PIN propio, CTA que sube con el teclado (`visualViewport`), relieve táctil en botones, sin resaltado de toque, sin selección en la interfaz, objetivos de 44 px, hover solo con mouse, hojas inferiores ligadas al historial con arrastre para cerrar, pestañas que no apilan historial y recuerdan su scroll (tocar la activa vuelve arriba), transiciones de empuje con View Transitions, título grande que se compacta con el scroll, curvas de resorte, `prefers-reduced-motion`, fuente Nunito local, Texto dinámico en el texto de lectura, háptica experimental (iOS 18+), caché persistente (abre al instante con los últimos datos), reconexión del tiempo real al volver a primer plano, aviso de nueva versión con botón Actualizar, botón Recargar en Ajustes, aviso sin conexión, librerías en archivos separados.

Peso: la app pesa 17 KB comprimida; con React, el router y el cliente de Supabase son unos 185 KB en la primera visita. Después todo sale de la caché del service worker.

## Estructura

```
supabase/migrations/   esquema, RLS, funciones y tiempo real
scripts/make-icons.mjs genera íconos y splash (npm i -D sharp && npm run icons)
src/lib/               supabase, sesión, datos y tiempo real, fechas, utilidades nativas
src/components/        piezas de la opción A (botón 3D, mascota, hoja, barra de pestañas…)
src/screens/           pantallas
```

## Decisiones tomadas donde no había especificación

- Semana de lunes a domingo; día según la zona horaria de la casa (America/Santiago, editable en `household.timezone`).
- Racha: sigue viva si el último registro fue hoy o ayer.
- Nivel de la mascota: el nivel L se alcanza con 50·L·(L+1) puntos de la casa; crece hasta 10 panqueques.
- "Tus favoritas": las 4 tareas más registradas por la persona en los últimos 90 días.
- Respuesta por defecto en cada detalle: la última que dio esa persona. La nota no se recuerda.
- Zona y sí/no son obligatorias al registrar (las estadísticas por zona dependen de eso); la nota es opcional.
- Reacciones: solo a registros de otra persona.
- "Recordar mi perfil en este teléfono" viene activado.

## Análisis (fase 2)

- Todo se calcula en Postgres (`daily_activity`, `stats_range`, `weekly_summary`); el teléfono recibe resultados agregados de pocos KB aunque haya años de registros.
- El historial se pagina de a 30 por cursor; la exportación baja de a 1.000 filas y solo cuando se pide.
- Vista, rango y filtros viven en la URL: volver atrás o recargar los conserva, y el resumen abre el historial ya filtrado por esa semana.
- CSV con separador `;` y BOM UTF-8: Excel en español lo abre bien con doble clic. En el iPhone se abre la hoja de compartir (Archivos, Mail, WhatsApp).
- Los colores de perfil no se distinguen bien entre sí para personas con daltonismo; por eso ningún gráfico depende solo del color: cada tramo lleva inicial y número.
- "Casi nadie atiende": zonas con menos del 5% de los registros del periodo (incluye las que tienen 0).
- "Siempre la misma persona": una tarea hecha 3 o más veces donde una persona hizo el 70% o más.

## Perfil, premios y administración (fases 3 y 4)

- **Mi perfil**: se abre tocando tu propio avatar en la hoja de perfiles (o el botón "Mi perfil"). Cambiar tu PIN pide primero el actual, para que otra persona del mismo teléfono no pueda cambiarlo.
- **Premios**: canjear gasta puntos disponibles; el ranking no cambia. No hay aprobación: el canje queda registrado y la casa se entera. Quien administra puede anular un canje hecho por error (los puntos vuelven).
- **Insignias** (12, derivadas de los registros, sin tabla): primera vez, 10 y 100 registros, 10 veces la misma tarea, semana completa (lunes a domingo), racha de 7 y de 30, tarea destacada, todas las zonas, primer premio, 1.000 y 5.000 puntos. No guardan fecha de obtención; si se borra un registro, una insignia puede volver a quedar pendiente.
- **Administración**: pide el PIN una vez por cada apertura de la app, aunque el teléfono haya quedado en el perfil de quien administra. El servidor valida igual cada cambio con `is_admin()`.
- Tareas, zonas, premios y perfiles **se archivan, no se borran**: el historial y los puntos se conservan y se pueden restaurar.
- Cada tarea admite como mucho una pregunta de zona y una nota (el registro guarda una sola de cada una); preguntas sí/no, las que quieras. El tipo de un detalle existente no se cambia; se quita y se agrega otro.
- Tarea destacada: vale solo para el día en que se elige (x1,5, x2 o x3), y se multiplica también por el multiplicador del perfil.
- Editar un registro permite cambiar zona y puntos otorgados; los totales y el ranking se ajustan solos (triggers).
- Teléfonos: lista de dispositivos vinculados con su perfil abierto y última actividad; se pueden desvincular uno a uno o crear un código nuevo que desvincula a todos los demás.
- En escritorio (más de 900 px) el panel usa hasta 980 px de ancho y tres columnas.

## Recuperación

- **Se borró el perfil administrador** (la app dice "Perfil no encontrado"): en SQL Editor crea uno nuevo
  ```sql
  with nuevo as (insert into profiles (name, color, role, has_pin, sort_order)
                 values ('Nombre', '#FF9600', 'admin', true, 0) returning id)
  insert into profile_secret (profile_id, pin_hash)
  select id, extensions.crypt('1234', extensions.gen_salt('bf', 8)) from nuevo;
  ```
- **Se olvidó un PIN**: `update profile_secret set pin_hash = extensions.crypt('1234', extensions.gen_salt('bf', 8)), failed_count = 0, locked_until = null where profile_id = 'ID';`
- **Se perdió el código de la casa**: `update household_secret set join_code_hash = extensions.crypt('NUEVOCOD', extensions.gen_salt('bf', 8)) where id = 1;` (8 caracteres, mayúsculas y números, sin O/0/I/1/L).
- Desde v1.3.1 la base de datos impide borrar al último administrador o el PIN de un perfil que lo usa, también desde el Table Editor.
