-- =====================================================================
-- Pancakes · fases 3 y 4 (v1.4): perfil, premios, insignias y administración
--   1. Crear perfiles con PIN en una sola llamada (create_profile) y
--      bloqueo de has_pin/admin sin PIN en INSERT directos por la API.
--   2. Guardar una tarea con sus detalles de forma atómica (save_task).
--   3. Reordenar catálogos (set_sort_order).
--   4. Insignias calculadas en SQL (my_badges), sin tabla.
--   5. Premios y canjes recientes en home_snapshot.
-- Idempotente: se puede ejecutar más de una vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Perfiles
-- ---------------------------------------------------------------------

-- Un INSERT directo desde la app no puede marcar has_pin (quedaría un perfil sin
-- PIN real e imposible de abrir) ni crear un admin sin PIN. Desde el Table Editor
-- (superusuario) sí se permite, para la recuperación descrita en el README.
-- SECURITY INVOKER a propósito: current_user es 'authenticated' solo en un INSERT directo;
-- dentro de las funciones SECURITY DEFINER (setup_household, create_profile) es el dueño.
create or replace function public.guard_profiles_insert() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.has_pin := false;
    if new.role = 'admin' then raise exception 'Asigna un PIN antes de hacerlo administrador'; end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_insert on public.profiles;
create trigger profiles_guard_insert before insert on public.profiles
  for each row execute function public.guard_profiles_insert();

-- Crea un perfil (y su PIN, si viene) en una sola transacción. Solo admin.
create or replace function public.create_profile(
  p_name text, p_color text, p_role text default 'member', p_multiplier numeric default 1, p_pin text default null
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid;
begin
  if not is_admin() then raise exception 'Solo el administrador'; end if;
  if coalesce(p_role, 'member') not in ('admin', 'member') then raise exception 'Rol no válido'; end if;
  if p_pin is not null and p_pin !~ '^[0-9]{4}$' then raise exception 'El PIN debe tener 4 dígitos'; end if;
  if p_role = 'admin' and p_pin is null then raise exception 'Un administrador necesita PIN'; end if;
  insert into profiles(name, color, role, points_multiplier, has_pin, sort_order)
  values (trim(p_name), p_color, coalesce(p_role, 'member'), coalesce(p_multiplier, 1), p_pin is not null,
          coalesce((select max(sort_order) + 1 from profiles), 0))
  returning id into v_id;
  if p_pin is not null then
    insert into profile_secret(profile_id, pin_hash) values (v_id, crypt(p_pin, gen_salt('bf', 8)));
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 2. Tareas con sus detalles
-- p_fields: [{ "id": uuid|null, "kind": "zone"|"yesno"|"note", "label": text }] en orden.
-- El tipo de un detalle existente no cambia (las respuestas guardadas dependen de él).
-- Como mucho una zona y una nota por tarea (register_log usa una sola de cada una).
-- ---------------------------------------------------------------------
create or replace function public.save_task(
  p_task uuid, p_name text, p_icon text, p_points int, p_fields jsonb default '[]'::jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := p_task;
  f    jsonb;
  i    int := 0;
  v_fid uuid;
begin
  if not is_admin() then raise exception 'Solo el administrador'; end if;
  if jsonb_typeof(coalesce(p_fields, '[]'::jsonb)) <> 'array' then raise exception 'Detalles no válidos'; end if;
  if (select count(*) from jsonb_array_elements(p_fields) e where e->>'kind' = 'zone') > 1 then
    raise exception 'Solo puede haber una pregunta de zona por tarea';
  end if;
  if (select count(*) from jsonb_array_elements(p_fields) e where e->>'kind' = 'note') > 1 then
    raise exception 'Solo puede haber una nota por tarea';
  end if;

  if v_id is null then
    insert into tasks(name, icon, points, sort_order)
    values (trim(p_name), p_icon, p_points, coalesce((select max(sort_order) + 1 from tasks), 0))
    returning id into v_id;
  else
    update tasks set name = trim(p_name), icon = p_icon, points = p_points where id = v_id;
    if not found then raise exception 'Tarea no encontrada'; end if;
  end if;

  delete from task_fields
   where task_id = v_id
     and id not in (select (e->>'id')::uuid from jsonb_array_elements(p_fields) e where nullif(e->>'id', '') is not null);

  for f in select value from jsonb_array_elements(p_fields) loop
    if coalesce(f->>'kind', '') not in ('zone', 'yesno', 'note') then raise exception 'Tipo de detalle no válido'; end if;
    v_fid := nullif(f->>'id', '')::uuid;
    if v_fid is not null and exists (select 1 from task_fields where id = v_fid and task_id = v_id) then
      update task_fields set label = trim(f->>'label'), sort_order = i where id = v_fid;
    else
      insert into task_fields(task_id, kind, label, sort_order) values (v_id, f->>'kind', trim(f->>'label'), i);
    end if;
    i := i + 1;
  end loop;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 3. Orden de los catálogos
-- ---------------------------------------------------------------------
create or replace function public.set_sort_order(p_table text, p_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Solo el administrador'; end if;
  if p_table not in ('tasks', 'zones', 'rewards', 'profiles') then raise exception 'Catálogo no válido'; end if;
  execute format(
    'update %I t set sort_order = x.ord - 1 from unnest($1) with ordinality as x(id, ord) where t.id = x.id', p_table)
  using p_ids;
end $$;

-- ---------------------------------------------------------------------
-- 4. Insignias (derivadas; sin tabla ni fecha de obtención)
-- SECURITY INVOKER: respeta RLS. Sin perfil activo devuelve una lista vacía.
-- ---------------------------------------------------------------------
create or replace function public.my_badges(p_profile uuid default null) returns jsonb
language sql stable as $$
  with who as (select coalesce(p_profile, me()) as id),
  l as (select l.* from logs l, who where l.profile_id = who.id),
  tot as (select coalesce(t.total, 0) total, coalesce(t.logs, 0) n
          from who left join profile_totals t on t.profile_id = who.id),
  top as (select task_name, count(*) n from l group by task_name order by count(*) desc, max(created_at) desc limit 1),
  best as (select coalesce((select s.best from streaks() s, who where s.profile_id = who.id), 0) v),
  week as (select coalesce(max(c), 0) v from (
             select count(distinct logged_on) c from l group by date_trunc('week', logged_on)) w),
  zones_all as (select count(*) v from zones where not archived),
  zones_mine as (select count(distinct l.zone_id) v from l join zones z on z.id = l.zone_id and not z.archived),
  redeemed as (select count(*) v from redemptions r, who where r.profile_id = who.id),
  feat as (select count(*) v from l where featured),
  b(ord, id, name, description, progress, goal) as (
    select 1, 'first',     'Primera vez',      'Registra tu primera tarea',              (select n from tot), 1 union all
    select 2, 'ten',       'Diez registros',   'Registra 10 tareas',                     (select n from tot), 10 union all
    select 3, 'same10',    coalesce('10 veces: ' || (select task_name from top where n >= 10), '10 veces lo mismo'),
                                               'Haz 10 veces la misma tarea',            coalesce((select n from top), 0), 10 union all
    select 4, 'week',      'Semana completa',  'Registra algo los 7 días de una semana', (select v from week), 7 union all
    select 5, 'streak7',   'Racha de 7',       '7 días seguidos ayudando',               (select v from best), 7 union all
    select 6, 'featured',  'Destacada',        'Haz la tarea destacada del día',         (select v from feat), 1 union all
    select 7, 'zones',     'Todas las zonas',  'Ayuda en cada zona de la casa',          (select v from zones_mine), greatest((select v from zones_all), 1) union all
    select 8, 'reward',    'Primer premio',    'Canjea tu primer premio',                (select v from redeemed), 1 union all
    select 9, 'hundred',   'Cien registros',   'Registra 100 tareas',                    (select n from tot), 100 union all
    select 10, 'streak30', 'Racha de 30',      '30 días seguidos ayudando',              (select v from best), 30 union all
    select 11, 'k1',       'Mil puntos',       'Junta 1.000 puntos',                     (select total from tot), 1000 union all
    select 12, 'k5',       'Cinco mil puntos', 'Junta 5.000 puntos',                     (select total from tot), 5000
  )
  select case when (select id from who) is null then '[]'::jsonb else
    (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'description', description,
       'progress', least(progress, goal), 'goal', goal, 'earned', progress >= goal) order by ord) from b)
  end;
$$;

-- ---------------------------------------------------------------------
-- 5. home_snapshot con premios y mis canjes recientes
-- ---------------------------------------------------------------------
create or replace function public.home_snapshot(p_week_from date, p_week_to date, p_month_from date, p_month_to date)
returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'household', (select to_jsonb(h) from household h where id = 1),
    'active_profile_id', (select active_profile_id from devices where user_id = auth.uid()),
    'profiles', coalesce((select jsonb_agg(to_jsonb(p) order by p.sort_order, p.created_at) from profiles p where not p.archived), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object('task_fields',
                coalesce((select jsonb_agg(to_jsonb(f) order by f.sort_order) from task_fields f where f.task_id = t.id), '[]'::jsonb))
              order by t.sort_order, t.created_at) from tasks t where not t.archived), '[]'::jsonb),
    'zones', coalesce((select jsonb_agg(to_jsonb(z) order by z.sort_order, z.name) from zones z where not z.archived), '[]'::jsonb),
    'rewards', coalesce((select jsonb_agg(to_jsonb(r) order by r.sort_order, r.cost) from rewards r where not r.archived), '[]'::jsonb),
    'week',  coalesce((select jsonb_agg(to_jsonb(x)) from leaderboard(p_week_from, p_week_to) x), '[]'::jsonb),
    'month', coalesce((select jsonb_agg(to_jsonb(x)) from leaderboard(p_month_from, p_month_to) x), '[]'::jsonb),
    'points', coalesce((select jsonb_agg(to_jsonb(x)) from profile_points() x), '[]'::jsonb),
    'streaks', coalesce((select jsonb_agg(to_jsonb(x)) from streaks() x), '[]'::jsonb),
    'house_points', house_points(),
    'feed', coalesce((select jsonb_agg(to_jsonb(l) - 'answers' || jsonb_build_object('answers', '{}'::jsonb, 'reactions',
                coalesce((select jsonb_agg(to_jsonb(r)) from reactions r where r.log_id = l.id), '[]'::jsonb))
              order by l.created_at desc)
              from (select * from logs order by created_at desc limit 40) l), '[]'::jsonb),
    'my_stats', case when me() is null then null else my_task_stats() end
  );
$$;

-- ---------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------
revoke execute on function public.guard_profiles_insert() from public, anon, authenticated;
revoke execute on function
  public.create_profile(text, text, text, numeric, text), public.save_task(uuid, text, text, int, jsonb),
  public.set_sort_order(text, uuid[]), public.my_badges(uuid)
from public, anon;
grant execute on function
  public.create_profile(text, text, text, numeric, text), public.save_task(uuid, text, text, int, jsonb),
  public.set_sort_order(text, uuid[]), public.my_badges(uuid), public.home_snapshot(date, date, date, date)
to authenticated;
