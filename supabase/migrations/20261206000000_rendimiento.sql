-- =====================================================================
-- Pancakes · rendimiento (v1.2)
--   1. Políticas RLS con (select f()): la función se evalúa una vez por consulta, no por fila.
--   2. Totales por perfil mantenidos por triggers (ranking total, puntos, mascota sin recorrer logs).
--   3. Índices para estadísticas por tarea y zona.
--   4. Rachas acotadas a los últimos 400 días.
--   5. my_task_stats(): favoritas, últimas respuestas y días recientes, en vez de bajar registros.
--   6. home_snapshot(): todo lo que necesita la app al abrir, en una sola llamada.
-- Se puede ejecutar sobre la migración inicial sin perder datos.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Políticas
-- ---------------------------------------------------------------------
drop policy if exists household_read  on public.household;
drop policy if exists household_admin on public.household;
drop policy if exists profiles_read   on public.profiles;
drop policy if exists profiles_insert on public.profiles;
drop policy if exists profiles_update on public.profiles;
drop policy if exists zones_read  on public.zones;
drop policy if exists zones_write on public.zones;
drop policy if exists tasks_read  on public.tasks;
drop policy if exists tasks_write on public.tasks;
drop policy if exists fields_read  on public.task_fields;
drop policy if exists fields_write on public.task_fields;
drop policy if exists rewards_read  on public.rewards;
drop policy if exists rewards_write on public.rewards;
drop policy if exists devices_read   on public.devices;
drop policy if exists devices_delete on public.devices;
drop policy if exists logs_read  on public.logs;
drop policy if exists logs_undo  on public.logs;
drop policy if exists logs_admin on public.logs;
drop policy if exists reactions_read   on public.reactions;
drop policy if exists reactions_insert on public.reactions;
drop policy if exists reactions_delete on public.reactions;
drop policy if exists redemptions_read   on public.redemptions;
drop policy if exists redemptions_delete on public.redemptions;

create policy household_read  on public.household for select to authenticated using ((select is_device()));
create policy household_admin on public.household for update to authenticated using ((select is_admin())) with check ((select is_admin()));

create policy profiles_read   on public.profiles for select to authenticated using ((select is_device()));
create policy profiles_insert on public.profiles for insert to authenticated with check ((select is_admin()));
create policy profiles_update on public.profiles for update to authenticated using ((select is_admin())) with check ((select is_admin()));

create policy zones_read  on public.zones for select to authenticated using ((select is_device()));
create policy zones_write on public.zones for all    to authenticated using ((select is_admin())) with check ((select is_admin()));

create policy tasks_read  on public.tasks for select to authenticated using ((select is_device()));
create policy tasks_write on public.tasks for all    to authenticated using ((select is_admin())) with check ((select is_admin()));

create policy fields_read  on public.task_fields for select to authenticated using ((select is_device()));
create policy fields_write on public.task_fields for all    to authenticated using ((select is_admin())) with check ((select is_admin()));

create policy rewards_read  on public.rewards for select to authenticated using ((select is_device()));
create policy rewards_write on public.rewards for all    to authenticated using ((select is_admin())) with check ((select is_admin()));

create policy devices_read   on public.devices for select to authenticated using (user_id = (select auth.uid()) or (select is_admin()));
create policy devices_delete on public.devices for delete to authenticated using (user_id = (select auth.uid()) or (select is_admin()));

create policy logs_read  on public.logs for select to authenticated using ((select is_device()));
create policy logs_undo  on public.logs for delete to authenticated
  using ((profile_id = (select me()) and created_at > now() - interval '5 minutes') or (select is_admin()));
create policy logs_admin on public.logs for update to authenticated using ((select is_admin())) with check ((select is_admin()));

create policy reactions_read   on public.reactions for select to authenticated using ((select is_device()));
create policy reactions_insert on public.reactions for insert to authenticated
  with check (
    profile_id = (select me())
    and exists (select 1 from logs l where l.id = log_id and l.profile_id <> (select me()))
  );
create policy reactions_delete on public.reactions for delete to authenticated
  using (profile_id = (select me()) or (select is_admin()));

create policy redemptions_read   on public.redemptions for select to authenticated using ((select is_device()));
create policy redemptions_delete on public.redemptions for delete to authenticated using ((select is_admin()));

-- ---------------------------------------------------------------------
-- 2. Totales por perfil
-- ---------------------------------------------------------------------
create table if not exists public.profile_totals (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  total      bigint not null default 0,   -- puntos de todos los registros (ranking)
  logs       bigint not null default 0,
  spent      bigint not null default 0    -- puntos canjeados
);
alter table public.profile_totals enable row level security;
revoke all on public.profile_totals from anon, authenticated;
grant select on public.profile_totals to authenticated;
drop policy if exists totals_read on public.profile_totals;
create policy totals_read on public.profile_totals for select to authenticated using ((select is_device()));

insert into public.profile_totals(profile_id, total, logs, spent)
select p.id,
       coalesce((select sum(points) from logs where profile_id = p.id), 0),
       coalesce((select count(*)    from logs where profile_id = p.id), 0),
       coalesce((select sum(cost)   from redemptions where profile_id = p.id), 0)
from profiles p
on conflict (profile_id) do update set total = excluded.total, logs = excluded.logs, spent = excluded.spent;

create or replace function public.totals_on_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profile_totals(profile_id) values (new.id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists profiles_totals on public.profiles;
create trigger profiles_totals after insert on public.profiles
  for each row execute function public.totals_on_profile();

create or replace function public.totals_on_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('DELETE', 'UPDATE') then
    update profile_totals set total = total - old.points, logs = logs - 1 where profile_id = old.profile_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    insert into profile_totals(profile_id, total, logs) values (new.profile_id, new.points, 1)
      on conflict (profile_id) do update set total = profile_totals.total + excluded.total, logs = profile_totals.logs + 1;
  end if;
  return null;
end $$;
drop trigger if exists logs_totals on public.logs;
create trigger logs_totals after insert or delete or update of points, profile_id on public.logs
  for each row execute function public.totals_on_log();

create or replace function public.totals_on_redemption() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    update profile_totals set spent = spent - old.cost where profile_id = old.profile_id;
  else
    insert into profile_totals(profile_id, spent) values (new.profile_id, new.cost)
      on conflict (profile_id) do update set spent = profile_totals.spent + excluded.spent;
  end if;
  return null;
end $$;
drop trigger if exists redemptions_totals on public.redemptions;
create trigger redemptions_totals after insert or delete on public.redemptions
  for each row execute function public.totals_on_redemption();

create or replace function public.profile_points()
returns table(profile_id uuid, total bigint, spent bigint, available bigint)
language sql stable as $$
  select p.id, coalesce(t.total, 0), coalesce(t.spent, 0), coalesce(t.total, 0) - coalesce(t.spent, 0)
  from profiles p left join profile_totals t on t.profile_id = p.id
  where not p.archived;
$$;

create or replace function public.house_points() returns bigint
language sql stable as $$ select coalesce(sum(total), 0)::bigint from profile_totals; $$;

create or replace function public.leaderboard(p_from date default null, p_to date default null)
returns table(profile_id uuid, points bigint, logs bigint)
language sql stable as $$
  select p.id,
         case when p_from is null and p_to is null then coalesce(t.total, 0)
              else coalesce((select sum(l.points) from logs l where l.profile_id = p.id
                              and (p_from is null or l.logged_on >= p_from)
                              and (p_to   is null or l.logged_on <= p_to)), 0) end,
         case when p_from is null and p_to is null then coalesce(t.logs, 0)
              else (select count(*) from logs l where l.profile_id = p.id
                     and (p_from is null or l.logged_on >= p_from)
                     and (p_to   is null or l.logged_on <= p_to)) end
  from profiles p left join profile_totals t on t.profile_id = p.id
  where not p.archived;
$$;

-- redeem_reward usa los totales en vez de sumar todo
create or replace function public.redeem_reward(p_reward uuid) returns public.redemptions
language plpgsql security definer set search_path = public as $$
declare
  v_me  uuid := me();
  v_rw  rewards%rowtype;
  v_av  bigint;
  v_row redemptions%rowtype;
begin
  if v_me is null then raise exception 'Elige tu perfil primero'; end if;
  select * into v_rw from rewards where id = p_reward and not archived;
  if not found then raise exception 'Premio no disponible'; end if;
  select total - spent into v_av from profile_totals where profile_id = v_me for update;
  if coalesce(v_av, 0) < v_rw.cost then raise exception 'No te alcanzan los puntos'; end if;
  insert into redemptions(profile_id, reward_id, reward_name, cost)
  values (v_me, v_rw.id, v_rw.name, v_rw.cost) returning * into v_row;
  return v_row;
end $$;

-- ---------------------------------------------------------------------
-- 3. Índices para estadísticas
-- ---------------------------------------------------------------------
create index if not exists logs_task_day on public.logs(task_id, logged_on);
create index if not exists logs_zone_day on public.logs(zone_id, logged_on);

-- ---------------------------------------------------------------------
-- 4. Rachas: solo los últimos 400 días
-- ---------------------------------------------------------------------
create or replace function public.streaks()
returns table(profile_id uuid, current int, best int, last_day date)
language sql stable as $$
  with d as (
    select distinct profile_id, logged_on from logs where logged_on >= house_today() - 400
  ), g as (
    select profile_id, logged_on,
           logged_on - (row_number() over (partition by profile_id order by logged_on))::int as grp
    from d
  ), runs as (
    select profile_id, max(logged_on) as end_day, count(*)::int as len
    from g group by profile_id, grp
  )
  select p.id,
         coalesce((select r.len from runs r where r.profile_id = p.id and r.end_day >= house_today() - 1
                   order by r.end_day desc limit 1), 0),
         coalesce((select max(r.len) from runs r where r.profile_id = p.id), 0),
         (select max(r.end_day) from runs r where r.profile_id = p.id)
  from profiles p where not p.archived;
$$;

-- ---------------------------------------------------------------------
-- 5. Estadísticas livianas del perfil activo
-- ---------------------------------------------------------------------
create or replace function public.my_task_stats() returns jsonb
language sql stable as $$
  with mine as (
    select task_id, answers, logged_on, created_at from logs
    where profile_id = me() and logged_on >= house_today() - 90
  )
  select jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(task_id, n)
                        from (select task_id, count(*) n from mine where task_id is not null group by 1) c), '{}'::jsonb),
    'last_answers', coalesce((select jsonb_object_agg(k, v) from (
                        select distinct on (e.key) e.key as k, e.value as v
                        from mine, jsonb_each(mine.answers) e
                        order by e.key, mine.created_at desc) a), '{}'::jsonb),
    'days', coalesce((select jsonb_agg(distinct logged_on) from mine where logged_on >= house_today() - 14), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------------
-- 6. Todo lo necesario al abrir, en una llamada (respeta RLS)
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
-- Permisos y tiempo real
-- ---------------------------------------------------------------------
revoke execute on function public.totals_on_profile(), public.totals_on_log(), public.totals_on_redemption() from public, anon, authenticated;
revoke execute on function public.my_task_stats(), public.home_snapshot(date, date, date, date) from public, anon;
grant execute on function public.my_task_stats(), public.home_snapshot(date, date, date, date),
  public.profile_points(), public.house_points(), public.leaderboard(date, date), public.streaks(),
  public.redeem_reward(uuid) to authenticated;
