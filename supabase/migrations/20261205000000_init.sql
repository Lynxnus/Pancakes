-- =====================================================================
-- Pancakes · esquema inicial
--
-- Modelo de acceso (una sola casa):
--   1. Cada dispositivo inicia sesión anónima en Supabase Auth.
--   2. El dispositivo se vincula a la casa con un código (join_household)
--      o, la primera vez, crea la casa (setup_household).
--   3. En el dispositivo vinculado, la persona elige su perfil
--      (enter_profile, con PIN opcional verificado en el servidor).
--   4. Las políticas RLS leen el perfil activo del dispositivo:
--        is_device()  -> el usuario anónimo pertenece a la casa
--        me()         -> perfil activo del dispositivo
--        is_admin()   -> el perfil activo es administrador
--
-- Premisas: no hay estados por tarea ni verificación de registros.
-- Los registros guardan los puntos otorgados en ese momento.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------

create table public.household (
  id                  smallint primary key default 1 check (id = 1),
  name                text not null default 'Nuestra casa',
  timezone            text not null default 'America/Santiago',
  featured_task_id    uuid,
  featured_multiplier numeric(3,1) not null default 2 check (featured_multiplier between 1 and 5),
  featured_on         date,
  created_at          timestamptz not null default now()
);

create table public.household_secret (
  id             smallint primary key default 1 check (id = 1),
  join_code_hash text not null
);

create table public.profiles (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(trim(name)) between 1 and 24),
  color             text not null default '#58CC02',
  role              text not null default 'member' check (role in ('admin','member')),
  points_multiplier numeric(3,1) not null default 1 check (points_multiplier between 0.5 and 3),
  has_pin           boolean not null default false,
  sort_order        int not null default 0,
  archived          boolean not null default false,
  created_at        timestamptz not null default now()
);

create table public.profile_secret (
  profile_id   uuid primary key references public.profiles(id) on delete cascade,
  pin_hash     text,
  failed_count int not null default 0,
  locked_until timestamptz
);

create table public.devices (
  user_id           uuid primary key,          -- auth.users.id (anónimo)
  active_profile_id uuid references public.profiles(id) on delete set null,
  label             text,
  joined_at         timestamptz not null default now(),
  last_seen_at      timestamptz not null default now()
);

create table public.zones (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 30),
  sort_order int not null default 0,
  archived   boolean not null default false
);

create table public.tasks (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 40),
  icon       text not null default 'broom',
  points     int  not null check (points between 1 and 1000),
  sort_order int  not null default 0,
  archived   boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.household
  add constraint household_featured_fk foreign key (featured_task_id)
  references public.tasks(id) on delete set null;

-- Campos de detalle que se preguntan al registrar una tarea.
--   zone  -> elegir una zona del catálogo global
--   yesno -> pregunta sí/no
--   note  -> texto libre opcional
create table public.task_fields (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  kind       text not null check (kind in ('zone','yesno','note')),
  label      text not null check (length(trim(label)) between 1 and 60),
  sort_order int  not null default 0
);
create index on public.task_fields(task_id);

-- Registro de lo que alguien dice que hizo. Inmutable salvo por el admin.
create table public.logs (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id),
  task_id     uuid references public.tasks(id) on delete set null,
  task_name   text not null,            -- copia al momento de registrar
  task_icon   text not null,
  base_points int  not null,
  multiplier  numeric(4,2) not null default 1,
  points      int  not null check (points >= 0),
  featured    boolean not null default false,
  zone_id     uuid references public.zones(id) on delete set null,
  answers     jsonb not null default '{}'::jsonb,  -- { field_id: valor }
  note        text check (note is null or length(note) <= 280),
  logged_on   date not null,            -- día local de la casa
  created_at  timestamptz not null default now()
);
create index on public.logs(logged_on desc);
create index on public.logs(profile_id, logged_on desc);
create index on public.logs(task_id);
create index on public.logs(created_at desc);

create table public.reactions (
  log_id     uuid not null references public.logs(id) on delete cascade,
  profile_id uuid not null references public.profiles(id),
  kind       text not null check (kind in ('heart','star','flame')),
  created_at timestamptz not null default now(),
  primary key (log_id, profile_id, kind)
);

create table public.rewards (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 50),
  cost       int  not null check (cost between 1 and 100000),
  sort_order int  not null default 0,
  archived   boolean not null default false
);

-- Canjes: gastan "puntos disponibles" sin tocar los "puntos totales".
create table public.redemptions (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id),
  reward_id   uuid references public.rewards(id) on delete set null,
  reward_name text not null,
  cost        int  not null,
  created_at  timestamptz not null default now()
);
create index on public.redemptions(profile_id);

-- ---------------------------------------------------------------------
-- Funciones auxiliares de acceso (SECURITY DEFINER para evitar recursión RLS)
-- ---------------------------------------------------------------------

create or replace function public.is_device() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from devices where user_id = auth.uid());
$$;

create or replace function public.me() returns uuid
language sql stable security definer set search_path = public as $$
  select d.active_profile_id
  from devices d join profiles p on p.id = d.active_profile_id
  where d.user_id = auth.uid() and not p.archived;
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from devices d join profiles p on p.id = d.active_profile_id
    where d.user_id = auth.uid() and p.role = 'admin' and not p.archived
  );
$$;

create or replace function public.house_today() returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce((select timezone from household where id = 1), 'America/Santiago'))::date;
$$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------

alter table public.household        enable row level security;
alter table public.household_secret enable row level security;
alter table public.profiles         enable row level security;
alter table public.profile_secret   enable row level security;
alter table public.devices          enable row level security;
alter table public.zones            enable row level security;
alter table public.tasks            enable row level security;
alter table public.task_fields      enable row level security;
alter table public.logs             enable row level security;
alter table public.reactions        enable row level security;
alter table public.rewards          enable row level security;
alter table public.redemptions      enable row level security;

-- Secretos: sin políticas = nadie los lee por la API.
revoke all on public.household_secret from anon, authenticated;
revoke all on public.profile_secret   from anon, authenticated;
-- anon no ve nada: todo pasa por un usuario autenticado (anónimo de Auth).
revoke all on all tables in schema public from anon;

-- Catálogos: lectura para la casa, escritura solo admin.
create policy household_read  on public.household for select to authenticated using (is_device());
create policy household_admin on public.household for update to authenticated using (is_admin()) with check (is_admin());

create policy profiles_read   on public.profiles for select to authenticated using (is_device());
create policy profiles_insert on public.profiles for insert to authenticated with check (is_admin());
create policy profiles_update on public.profiles for update to authenticated using (is_admin()) with check (is_admin());

create policy zones_read  on public.zones for select to authenticated using (is_device());
create policy zones_write on public.zones for all    to authenticated using (is_admin()) with check (is_admin());

create policy tasks_read  on public.tasks for select to authenticated using (is_device());
create policy tasks_write on public.tasks for all    to authenticated using (is_admin()) with check (is_admin());

create policy fields_read  on public.task_fields for select to authenticated using (is_device());
create policy fields_write on public.task_fields for all    to authenticated using (is_admin()) with check (is_admin());

create policy rewards_read  on public.rewards for select to authenticated using (is_device());
create policy rewards_write on public.rewards for all    to authenticated using (is_admin()) with check (is_admin());

-- Dispositivos: cada uno ve el suyo; el admin ve y revoca todos.
create policy devices_read   on public.devices for select to authenticated using (user_id = auth.uid() or is_admin());
create policy devices_delete on public.devices for delete to authenticated using (user_id = auth.uid() or is_admin());

-- Registros: toda la casa los ve. Se crean solo por register_log().
-- Deshacer: el autor puede borrar el suyo durante 5 minutos. El admin edita o borra cualquiera.
create policy logs_read   on public.logs for select to authenticated using (is_device());
create policy logs_undo   on public.logs for delete to authenticated
  using ((profile_id = me() and created_at > now() - interval '5 minutes') or is_admin());
create policy logs_admin  on public.logs for update to authenticated using (is_admin()) with check (is_admin());

-- Reacciones: felicitar a otra persona por su registro.
create policy reactions_read   on public.reactions for select to authenticated using (is_device());
create policy reactions_insert on public.reactions for insert to authenticated
  with check (
    profile_id = me()
    and exists (select 1 from logs l where l.id = log_id and l.profile_id <> me())
  );
create policy reactions_delete on public.reactions for delete to authenticated
  using (profile_id = me() or is_admin());

-- Canjes: se ven en la casa; se crean por redeem_reward(); el admin puede anular.
create policy redemptions_read   on public.redemptions for select to authenticated using (is_device());
create policy redemptions_delete on public.redemptions for delete to authenticated using (is_admin());

-- Escrituras directas que no deben existir (van por funciones).
revoke insert on public.logs, public.redemptions, public.devices from authenticated;
revoke update on public.devices from authenticated;

-- ---------------------------------------------------------------------
-- Configuración inicial y vinculación de dispositivos
-- ---------------------------------------------------------------------

create or replace function public.gen_join_code() returns text
language sql volatile as $$
  -- 8 caracteres sin ambiguos (sin 0/O/1/I/L)
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random()*31)::int, 1), '')
  from generate_series(1, 8);
$$;

create or replace function public.setup_status() returns text
language sql stable security definer set search_path = public as $$
  select case
    when not exists (select 1 from household) then 'empty'
    when exists (select 1 from devices where user_id = auth.uid()) then 'joined'
    else 'locked'
  end;
$$;

-- Crea la casa la primera vez. Devuelve el código para vincular otros teléfonos.
create or replace function public.setup_household(
  p_house_name text, p_admin_name text, p_admin_color text, p_admin_pin text
) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_code  text := gen_join_code();
  v_admin uuid;
  v_kitchen uuid; v_living uuid; v_bath uuid; v_patio uuid; v_room uuid;
  t uuid;
begin
  if auth.uid() is null then raise exception 'sin sesión'; end if;
  perform pg_advisory_xact_lock(4242);
  if exists (select 1 from household) then raise exception 'La casa ya está configurada'; end if;
  if p_admin_pin !~ '^[0-9]{4}$' then raise exception 'El PIN del administrador debe tener 4 dígitos'; end if;

  insert into household(id, name) values (1, coalesce(nullif(trim(p_house_name), ''), 'Nuestra casa'));
  insert into household_secret(id, join_code_hash) values (1, crypt(v_code, gen_salt('bf', 8)));

  insert into profiles(name, color, role, has_pin, sort_order)
  values (trim(p_admin_name), p_admin_color, 'admin', true, 0) returning id into v_admin;
  insert into profile_secret(profile_id, pin_hash) values (v_admin, crypt(p_admin_pin, gen_salt('bf', 8)));

  insert into devices(user_id, active_profile_id, label) values (auth.uid(), v_admin, 'Primer teléfono');

  -- Catálogo inicial editable por el admin
  insert into zones(name, sort_order) values ('Cocina', 0) returning id into v_kitchen;
  insert into zones(name, sort_order) values ('Living', 1) returning id into v_living;
  insert into zones(name, sort_order) values ('Baño', 2)   returning id into v_bath;
  insert into zones(name, sort_order) values ('Patio', 3)  returning id into v_patio;
  insert into zones(name, sort_order) values ('Pieza', 4)  returning id into v_room;

  insert into tasks(name, icon, points, sort_order) values ('Lavar la loza', 'dish', 8, 0) returning id into t;
  insert into task_fields(task_id, kind, label, sort_order) values (t, 'note', 'Nota', 0);

  insert into tasks(name, icon, points, sort_order) values ('Barrer el piso', 'broom', 6, 1) returning id into t;
  insert into task_fields(task_id, kind, label, sort_order) values
    (t, 'zone', '¿En qué parte de la casa?', 0), (t, 'note', 'Nota', 1);

  insert into tasks(name, icon, points, sort_order) values ('Sacar la basura', 'trash', 10, 2) returning id into t;
  insert into task_fields(task_id, kind, label, sort_order) values
    (t, 'zone', '¿En qué parte de la casa?', 0), (t, 'yesno', '¿Pusiste bolsa nueva?', 1), (t, 'note', 'Nota', 2);

  insert into tasks(name, icon, points, sort_order) values ('Limpiar los mesones', 'table', 5, 3) returning id into t;
  insert into task_fields(task_id, kind, label, sort_order) values (t, 'zone', '¿En qué parte de la casa?', 0);

  insert into tasks(name, icon, points, sort_order) values ('Doblar la ropa', 'laundry', 7, 4);
  insert into tasks(name, icon, points, sort_order) values ('Ordenar la pieza', 'bed', 6, 5);
  insert into tasks(name, icon, points, sort_order) values ('Regar las plantas', 'leaf', 4, 6);

  insert into rewards(name, cost, sort_order) values
    ('Elegir la película', 120, 0), ('Postre favorito', 150, 1), ('Elegir el almuerzo del domingo', 200, 2);

  return v_code;
end $$;

create or replace function public.join_household(p_code text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text;
begin
  if auth.uid() is null then raise exception 'sin sesión'; end if;
  select join_code_hash into v_hash from household_secret where id = 1;
  if v_hash is null then raise exception 'La casa aún no está configurada'; end if;
  -- Retardo fijo para encarecer intentos por fuerza bruta.
  perform pg_sleep(0.6);
  if crypt(upper(trim(p_code)), v_hash) <> v_hash then
    return false;
  end if;
  insert into devices(user_id) values (auth.uid()) on conflict (user_id) do nothing;
  return true;
end $$;

create or replace function public.regenerate_join_code(p_revoke_others boolean default false) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v_code text := gen_join_code();
begin
  if not is_admin() then raise exception 'Solo el administrador'; end if;
  update household_secret set join_code_hash = crypt(v_code, gen_salt('bf', 8)) where id = 1;
  if p_revoke_others then
    delete from devices where user_id <> auth.uid();
  end if;
  return v_code;
end $$;

-- ---------------------------------------------------------------------
-- Perfiles: entrar, salir y PIN
-- ---------------------------------------------------------------------

create or replace function public.enter_profile(p_profile uuid, p_pin text default null) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_prof profiles%rowtype;
  v_sec  profile_secret%rowtype;
begin
  if not is_device() then raise exception 'Dispositivo no vinculado'; end if;
  select * into v_prof from profiles where id = p_profile and not archived;
  if not found then raise exception 'Perfil no encontrado'; end if;

  if v_prof.has_pin then
    select * into v_sec from profile_secret where profile_id = p_profile for update;
    if v_sec.locked_until is not null and v_sec.locked_until > now() then
      return 'locked';
    end if;
    if p_pin is null or v_sec.pin_hash is null or crypt(p_pin, v_sec.pin_hash) <> v_sec.pin_hash then
      update profile_secret
         set failed_count = failed_count + 1,
             locked_until = case when failed_count + 1 >= 5 then now() + interval '60 seconds' else null end
       where profile_id = p_profile;
      return 'wrong_pin';
    end if;
    update profile_secret set failed_count = 0, locked_until = null where profile_id = p_profile;
  end if;

  update devices set active_profile_id = p_profile, last_seen_at = now() where user_id = auth.uid();
  return 'ok';
end $$;

create or replace function public.leave_profile() returns void
language sql security definer set search_path = public as $$
  update devices set active_profile_id = null where user_id = auth.uid();
$$;

-- Impide que el admin quite su propio rol o deje la casa sin administrador.
create or replace function public.guard_profiles() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.has_pin is distinct from old.has_pin and current_setting('pancakes.pin_change', true) is distinct from 'on' then
    new.has_pin := old.has_pin;  -- has_pin solo cambia vía set_profile_pin
  end if;
  if old.role = 'admin' and (new.role <> 'admin' or new.archived) then
    if not exists (select 1 from profiles where role = 'admin' and not archived and id <> old.id) then
      raise exception 'Debe quedar al menos un administrador';
    end if;
  end if;
  if new.role = 'admin' and not new.has_pin then
    raise exception 'Asigna un PIN antes de hacerlo administrador';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profiles();

-- Admin cambia el PIN de cualquiera; cada persona puede cambiar el suyo.
-- p_pin null quita el PIN (no permitido para administradores).
-- has_pin solo cambia aquí: el trigger lo bloquea en cualquier otro update.
create or replace function public.set_profile_pin(p_profile uuid, p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_role text;
begin
  if not (is_admin() or p_profile = me()) then raise exception 'Sin permiso'; end if;
  perform set_config('pancakes.pin_change', 'on', true);
  select role into v_role from profiles where id = p_profile;
  if v_role is null then raise exception 'Perfil no encontrado'; end if;
  if p_pin is null then
    if v_role = 'admin' then raise exception 'El administrador necesita PIN'; end if;
    insert into profile_secret(profile_id, pin_hash) values (p_profile, null)
      on conflict (profile_id) do update set pin_hash = null, failed_count = 0, locked_until = null;
    update profiles set has_pin = false where id = p_profile;
  else
    if p_pin !~ '^[0-9]{4}$' then raise exception 'El PIN debe tener 4 dígitos'; end if;
    insert into profile_secret(profile_id, pin_hash) values (p_profile, crypt(p_pin, gen_salt('bf', 8)))
      on conflict (profile_id) do update set pin_hash = excluded.pin_hash, failed_count = 0, locked_until = null;
    update profiles set has_pin = true where id = p_profile;
  end if;
  perform set_config('pancakes.pin_change', 'off', true);
end $$;

-- ---------------------------------------------------------------------
-- Registrar una tarea
-- ---------------------------------------------------------------------

create or replace function public.register_log(p_task uuid, p_answers jsonb default '{}'::jsonb, p_note text default null)
returns public.logs
language plpgsql security definer set search_path = public as $$
declare
  v_me    uuid := me();
  v_task  tasks%rowtype;
  v_house household%rowtype;
  v_pmult numeric;
  v_fmult numeric := 1;
  v_feat  boolean := false;
  v_zone  uuid;
  v_today date := house_today();
  v_clean jsonb := '{}'::jsonb;
  f       record;
  v_row   logs%rowtype;
begin
  if v_me is null then raise exception 'Elige tu perfil primero'; end if;
  select * into v_task from tasks where id = p_task and not archived;
  if not found then raise exception 'Tarea no disponible'; end if;
  select * into v_house from household where id = 1;
  select points_multiplier into v_pmult from profiles where id = v_me;

  if v_house.featured_task_id = p_task and v_house.featured_on = v_today then
    v_fmult := v_house.featured_multiplier; v_feat := true;
  end if;

  -- Solo se guardan respuestas a campos de esta tarea.
  for f in select id, kind from task_fields where task_id = p_task loop
    if p_answers ? f.id::text then
      if f.kind = 'zone' then
        if exists (select 1 from zones where id = (p_answers->>f.id::text)::uuid) then
          v_clean := v_clean || jsonb_build_object(f.id::text, p_answers->>f.id::text);
          v_zone := coalesce(v_zone, (p_answers->>f.id::text)::uuid);
        end if;
      elsif f.kind = 'yesno' then
        if jsonb_typeof(p_answers->f.id::text) = 'boolean' then
          v_clean := v_clean || jsonb_build_object(f.id::text, p_answers->f.id::text);
        end if;
      end if;
    end if;
  end loop;

  insert into logs(profile_id, task_id, task_name, task_icon, base_points, multiplier, points,
                   featured, zone_id, answers, note, logged_on)
  values (v_me, v_task.id, v_task.name, v_task.icon, v_task.points, v_fmult * v_pmult,
          greatest(1, round(v_task.points * v_fmult * v_pmult))::int,
          v_feat, v_zone, v_clean, nullif(left(trim(coalesce(p_note, '')), 280), ''), v_today)
  returning * into v_row;

  update devices set last_seen_at = now() where user_id = auth.uid();
  return v_row;
end $$;

-- ---------------------------------------------------------------------
-- Premios
-- ---------------------------------------------------------------------

create or replace function public.redeem_reward(p_reward uuid) returns public.redemptions
language plpgsql security definer set search_path = public as $$
declare
  v_me  uuid := me();
  v_rw  rewards%rowtype;
  v_av  int;
  v_row redemptions%rowtype;
begin
  if v_me is null then raise exception 'Elige tu perfil primero'; end if;
  perform pg_advisory_xact_lock(hashtext(v_me::text));
  select * into v_rw from rewards where id = p_reward and not archived;
  if not found then raise exception 'Premio no disponible'; end if;
  select coalesce((select sum(points) from logs where profile_id = v_me), 0)
       - coalesce((select sum(cost) from redemptions where profile_id = v_me), 0)
    into v_av;
  if v_av < v_rw.cost then raise exception 'No te alcanzan los puntos'; end if;
  insert into redemptions(profile_id, reward_id, reward_name, cost)
  values (v_me, v_rw.id, v_rw.name, v_rw.cost) returning * into v_row;
  return v_row;
end $$;

-- ---------------------------------------------------------------------
-- Lecturas agregadas (SECURITY INVOKER: respetan RLS)
-- ---------------------------------------------------------------------

-- Ranking entre dos fechas locales (inclusive). Nulls = sin límite.
create or replace function public.leaderboard(p_from date default null, p_to date default null)
returns table(profile_id uuid, points bigint, logs bigint)
language sql stable as $$
  select p.id, coalesce(sum(l.points), 0), count(l.id)
  from profiles p
  left join logs l on l.profile_id = p.id
    and (p_from is null or l.logged_on >= p_from)
    and (p_to   is null or l.logged_on <= p_to)
  where not p.archived
  group by p.id;
$$;

-- Puntos totales (ranking) y disponibles (para canjear).
create or replace function public.profile_points()
returns table(profile_id uuid, total bigint, spent bigint, available bigint)
language sql stable as $$
  select p.id,
         coalesce(l.s, 0),
         coalesce(r.s, 0),
         coalesce(l.s, 0) - coalesce(r.s, 0)
  from profiles p
  left join (select profile_id, sum(points) s from logs group by 1) l on l.profile_id = p.id
  left join (select profile_id, sum(cost) s from redemptions group by 1) r on r.profile_id = p.id
  where not p.archived;
$$;

-- Racha: días consecutivos con al menos un registro.
-- La racha actual sigue viva si el último día es hoy o ayer.
create or replace function public.streaks()
returns table(profile_id uuid, current int, best int, last_day date)
language sql stable as $$
  with d as (
    select distinct profile_id, logged_on from logs
  ), g as (
    select profile_id, logged_on,
           logged_on - (row_number() over (partition by profile_id order by logged_on))::int as grp
    from d
  ), runs as (
    select profile_id, min(logged_on) as start_day, max(logged_on) as end_day, count(*)::int as len
    from g group by profile_id, grp
  )
  select p.id,
         coalesce((select r.len from runs r where r.profile_id = p.id
                    and r.end_day >= house_today() - 1
                   order by r.end_day desc limit 1), 0),
         coalesce((select max(r.len) from runs r where r.profile_id = p.id), 0),
         (select max(r.end_day) from runs r where r.profile_id = p.id)
  from profiles p where not p.archived;
$$;

create or replace function public.house_points() returns bigint
language sql stable as $$ select coalesce(sum(points), 0) from logs; $$;

-- ---------------------------------------------------------------------
-- Permisos de ejecución
-- ---------------------------------------------------------------------

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_device(), public.me(), public.is_admin(), public.house_today(), public.setup_status(),
  public.setup_household(text, text, text, text), public.join_household(text),
  public.regenerate_join_code(boolean), public.enter_profile(uuid, text), public.leave_profile(),
  public.set_profile_pin(uuid, text), public.register_log(uuid, jsonb, text),
  public.redeem_reward(uuid), public.leaderboard(date, date), public.profile_points(),
  public.streaks(), public.house_points()
to authenticated;

-- ---------------------------------------------------------------------
-- Tiempo real
-- ---------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end $$;

alter publication supabase_realtime add table
  public.logs, public.reactions, public.redemptions, public.profiles,
  public.tasks, public.task_fields, public.zones, public.rewards, public.household;

-- Necesario para recibir el registro borrado completo (deshacer en otros teléfonos).
alter table public.logs      replica identity full;
alter table public.reactions replica identity full;
