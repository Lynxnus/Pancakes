# Rendimiento: riesgos y plan

Estado: [hecho] en v1.1 · [hecho v1.2] · [migración] requiere ejecutar SQL nuevo · [pendiente] solo código.

## Arranque
1. [hecho] El arranque esperaba 3 llamadas de red (sesión, estado del teléfono, perfil activo) antes de pintar. Ahora abre con lo último conocido y revalida detrás.
2. [hecho] Caché persistida: cada pantalla muestra lo último guardado y se actualiza sola.
3. [hecho] Esqueletos solo cuando no hay nada en caché; nunca ceros falsos.
4. [hecho v1.2] Al abrir se hacen unas 10 consultas en paralelo. Una función `home_snapshot()` devolvería todo en una sola ida y vuelta.
5. [pendiente] La caché se guarda en localStorage, que es síncrono: serializarla bloquea el hilo principal. Mitigado (escritura cada 3 s); lo correcto es IndexedDB asíncrono y excluir datos pesados.
6. [hecho] Librerías en archivos aparte y pantallas de primer uso bajo demanda.
7. [aviso] El plan gratis de Supabase pausa proyectos sin actividad durante 7 días. Con uso diario no pasa.
8. [aviso] El token dura 1 hora; al volver tras horas, la primera consulta espera una renovación extra.

## Base de datos
9. [hecho v1.2] Las políticas RLS llaman `is_device()` y `me()` por cada fila. Envolverlas como `(select is_device())` hace que Postgres las evalúe una vez por consulta. Es la optimización que recomienda Supabase y la más importante a medida que crece `logs`.
10. [hecho v1.2] Totales (`profile_points`, `house_points`, ranking total) recorren todos los registros en cada llamada. Con ~7.000 registros al año no se nota; a varios años, conviene una tabla de totales mantenida por trigger.
11. [hecho v1.2] Índices para la fase 2: `logs(task_id, logged_on)` y `logs(zone_id, logged_on)`.
12. [hecho v1.2] `streaks()` recorre todos los días con registro; limitarla a los últimos 400 días.
13. [pendiente] `select('*')` trae columnas que la pantalla no usa (`answers` en el feed, por ejemplo).

## Tiempo real
14. [hecho v1.2] Cada cambio hace que cada teléfono vuelva a pedir hasta 6 consultas. Mejor: aplicar el cambio recibido directo a la caché y refrescar solo los totales, agrupados.
15. [hecho v1.2] Tu propio registro vuelve como evento de tiempo real y provoca una segunda recarga; ignorar los eventos de cambios propios recientes.
16. [aviso] "Postgres Changes" verifica RLS por cada suscriptor y cambio. Para una casa sobra; con muchos teléfonos convendría Broadcast.
17. [hecho] Reconexión y recarga al volver a primer plano.

## Datos en el teléfono
18. [hecho] Registrar actualiza feed, ranking, puntos y mascota al instante; si el servidor falla, se revierte.
19. [hecho] Reacciones optimistas.
20. [hecho v1.2] Deshacer también debería quitar el registro de la pantalla antes de que responda el servidor.
21. [hecho v1.2] `myLogs` baja hasta 500 registros por persona para calcular favoritas y respuestas por defecto. Una función que devuelva solo conteos y últimas respuestas pesaría 50 veces menos.
22. [hecho] "Hoy" se recalcula a la medianoche y al volver a la app.
23. [hecho v1.3] Historial (fase 2) con paginación por cursor desde el inicio, nunca "traer todo".
24. [pendiente] Precargar en reposo los datos de la pantalla siguiente (Mapa al abrir Ranking).

## Render y animación
25. [hecho] Hojas: sin bloquear el body (eso forzaba recalcular la página y producía los saltos), transición por transform con la curva de iOS, arrastre con resistencia.
26. [hecho v1.2] Las barras de progreso animan `width` (recalcula layout); cambiar a `transform: scaleX`.
27. [hecho v1.2] La entrada escalonada de listas se repite cada vez que cambias de pestaña; animarla solo la primera vez.
28. [pendiente] La celebración re-renderiza toda la pantalla por la cuenta regresiva y el contador; aislarlos en componentes chicos.
29. [aviso] View Transitions toma una foto de toda la página; si en algún iPhone se siente pesado el "empujar", limitarlo al contenido.
30. [hecho] Sin desenfoques (`backdrop-filter`) en barras fijas: son de lo más caro en Safari.

## Medición
31. [pendiente] Registrar INP y tiempo hasta interacción con `web-vitals` en una tabla de Supabase, para medir con datos reales.
32. Safari > Desarrollo > tu iPhone > Línea de tiempo, para ver cuadros perdidos.
33. Supabase > Reports > Query performance, para ver las consultas más lentas.
