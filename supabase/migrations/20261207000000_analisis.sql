-- =====================================================================
-- Pancakes · análisis (fase 2)
-- Todas las funciones son SECURITY INVOKER: respetan RLS (solo la casa las ve)
-- y devuelven resultados ya agregados para que el teléfono baje pocos datos.
-- =====================================================================

-- Mapa de calor: ayuda por día en un rango.
create or replace function public.daily_activity(p_from date, p_to date)
returns table(day date, logs bigint, points bigint, people bigint)
language sql stable as $$
  select logged_on, count(*), coalesce(sum(points), 0), count(distinct profile_id)
  from logs
  where logged_on between p_from and p_to
  group by logged_on
  order by logged_on;
$$;

-- Estadísticas de un rango: por persona, por tarea y persona, y por zona.
create or replace function public.stats_range(p_from date, p_to date)
returns jsonb
language sql stable as $$
  with l as (select * from logs where logged_on between p_from and p_to)
  select jsonb_build_object(
    'by_person', coalesce((
      select jsonb_agg(jsonb_build_object('profile_id', profile_id, 'logs', n, 'points', pts, 'top_task', top) order by pts desc)
      from (
        select profile_id, count(*) n, sum(points) pts,
               (select task_name from l l2 where l2.profile_id = l.profile_id
                group by task_name order by count(*) desc, max(created_at) desc limit 1) top
        from l group by profile_id
      ) x), '[]'::jsonb),
    'by_task', coalesce((
      select jsonb_agg(jsonb_build_object('task_id', task_id, 'name', name, 'icon', icon, 'logs', total, 'people', people) order by total desc)
      from (
        select t.task_id, max(t.task_name) name, max(t.task_icon) icon, sum(t.n)::bigint total,
               jsonb_object_agg(t.profile_id, t.n) people
        from (
          select task_id, profile_id, max(task_name) task_name, max(task_icon) task_icon, count(*) n
          from l group by task_id, profile_id
        ) t
        group by t.task_id
      ) y), '[]'::jsonb),
    -- incluye zonas sin ningún registro: esas son las que "casi nadie atiende"
    'by_zone', coalesce((
      select jsonb_agg(jsonb_build_object('zone_id', z.id, 'name', z.name, 'logs', coalesce(c.n, 0)) order by coalesce(c.n, 0) desc, z.sort_order)
      from zones z
      left join (select zone_id, count(*) n from l where zone_id is not null group by zone_id) c on c.zone_id = z.id
      where not z.archived), '[]'::jsonb),
    'total_logs', (select count(*) from l),
    'total_points', (select coalesce(sum(points), 0) from l)
  );
$$;

-- Resumen semanal: persona destacada, tarea más y menos hecha, días fuertes y flojos.
create or replace function public.weekly_summary(p_from date)
returns jsonb
language sql stable as $$
  with l as (select * from logs where logged_on between p_from and p_from + 6),
  tc as (
    select t.id, t.name, t.icon, count(l.id) n
    from tasks t left join l on l.task_id = t.id
    where not t.archived
    group by t.id, t.name, t.icon, t.sort_order
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_from + 6,
    'total_logs', (select count(*) from l),
    'total_points', (select coalesce(sum(points), 0) from l),
    'people', coalesce((select jsonb_agg(jsonb_build_object('profile_id', profile_id, 'points', pts, 'logs', n) order by pts desc)
                        from (select profile_id, sum(points) pts, count(*) n from l group by profile_id) x), '[]'::jsonb),
    'most_task', (select jsonb_build_object('task_id', id, 'name', name, 'icon', icon, 'logs', n) from tc order by n desc, name limit 1),
    'least_task', (select jsonb_build_object('task_id', id, 'name', name, 'icon', icon, 'logs', n) from tc order by n asc, name limit 1),
    'days', (select jsonb_agg(jsonb_build_object('day', d::date, 'logs', coalesce(c.n, 0), 'points', coalesce(c.pts, 0)) order by d)
             from generate_series(p_from, p_from + 6, interval '1 day') d
             left join (select logged_on, count(*) n, sum(points) pts from l group by logged_on) c on c.logged_on = d::date)
  );
$$;

-- Historial y exportación: paginación por cursor (created_at, id) sobre este índice.
create index if not exists logs_created_id on public.logs(created_at desc, id desc);

revoke execute on function public.daily_activity(date, date), public.stats_range(date, date), public.weekly_summary(date) from public, anon;
grant execute on function public.daily_activity(date, date), public.stats_range(date, date), public.weekly_summary(date) to authenticated;
