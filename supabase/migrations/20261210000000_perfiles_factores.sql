-- =====================================================================
-- Pancakes · v1.5: perfiles desde cualquier teléfono y preguntas que cambian el puntaje
--   1. create_profile: cualquier teléfono vinculado crea perfiles de miembro
--      (multiplicador x1); rol admin, multiplicador y PIN ajeno siguen siendo del admin.
--   2. task_fields: preguntas "choice" (opciones con puntos) y puntos extra por "Sí".
--   3. save_task y register_log calculan el puntaje con esas respuestas.
-- Idempotente. Ejecutar ANTES de publicar la v1.5.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Crear perfiles
-- ---------------------------------------------------------------------
create or replace function public.create_profile(
  p_name text, p_color text, p_role text default 'member', p_multiplier numeric default 1, p_pin text default null
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid; v_admin boolean := is_admin();
begin
  if not is_device() then raise exception 'Dispositivo no vinculado'; end if;
  if not v_admin then
    -- Quien no administra solo crea miembros con multiplicador normal.
    if coalesce(p_role, 'member') <> 'member' then raise exception 'Solo quien administra crea administradores'; end if;
    p_multiplier := 1;
  end if;
  if length(trim(coalesce(p_name, ''))) not between 1 and 24 then raise exception 'El nombre debe tener entre 1 y 24 caracteres'; end if;
  if exists (select 1 from profiles where lower(trim(name)) = lower(trim(p_name)) and not archived) then
    raise exception 'Ya existe un perfil con ese nombre';
  end if;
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
-- 2. Preguntas con puntaje
--   yesno:  yes_points se suma si responde "Sí" (puede ser negativo).
--   choice: options = [{"id": "a1", "label": "Una bolsa", "points": 0}, ...]; se suma la elegida.
-- ---------------------------------------------------------------------
alter table public.task_fields add column if not exists options jsonb not null default '[]'::jsonb;
alter table public.task_fields add column if not exists yes_points int not null default 0;
alter table public.task_fields drop constraint if exists task_fields_kind_check;
alter table public.task_fields add constraint task_fields_kind_check check (kind in ('zone', 'yesno', 'note', 'choice'));
alter table public.task_fields drop constraint if exists task_fields_points_check;
alter table public.task_fields add constraint task_fields_points_check check (yes_points between -1000 and 1000);

-- Normaliza las opciones: id corto no vacío y único, texto 1–40, puntos -1000..1000.
create or replace function public.clean_options(p jsonb) returns jsonb
language plpgsql volatile as $$
declare o jsonb; out jsonb := '[]'::jsonb; ids text[] := '{}'; v_id text;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return '[]'::jsonb; end if;
  for o in select value from jsonb_array_elements(p) loop
    v_id := left(coalesce(nullif(o->>'id', ''), md5(random()::text)), 12);
    if v_id = any(ids) then v_id := left(md5(random()::text), 12); end if;
    if length(trim(coalesce(o->>'label', ''))) not between 1 and 40 then raise exception 'Cada opción necesita un texto (hasta 40 caracteres)'; end if;
    if coalesce((o->>'points')::int, 0) not between -1000 and 1000 then raise exception 'Puntos de opción fuera de rango'; end if;
    ids := ids || v_id;
    out := out || jsonb_build_array(jsonb_build_object('id', v_id, 'label', trim(o->>'label'), 'points', coalesce((o->>'points')::int, 0)));
  end loop;
  return out;
end $$;

create or replace function public.save_task(
  p_task uuid, p_name text, p_icon text, p_points int, p_fields jsonb default '[]'::jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := p_task;
  f    jsonb;
  i    int := 0;
  v_fid uuid;
  v_opts jsonb;
  v_yes int;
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
    if coalesce(f->>'kind', '') not in ('zone', 'yesno', 'note', 'choice') then raise exception 'Tipo de detalle no válido'; end if;
    v_opts := case when f->>'kind' = 'choice' then clean_options(f->'options') else '[]'::jsonb end;
    if f->>'kind' = 'choice' and jsonb_array_length(v_opts) < 2 then raise exception 'Una pregunta con opciones necesita al menos 2 opciones'; end if;
    v_yes := case when f->>'kind' = 'yesno' then coalesce((f->>'yes_points')::int, 0) else 0 end;
    v_fid := nullif(f->>'id', '')::uuid;
    if v_fid is not null and exists (select 1 from task_fields where id = v_fid and task_id = v_id) then
      update task_fields set label = trim(f->>'label'), sort_order = i, options = v_opts, yes_points = v_yes where id = v_fid;
    else
      insert into task_fields(task_id, kind, label, sort_order, options, yes_points)
      values (v_id, f->>'kind', trim(f->>'label'), i, v_opts, v_yes);
    end if;
    i := i + 1;
  end loop;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 3. Registrar: base = puntos de la tarea + extras de las respuestas
--    puntos = base × destacada × multiplicador del perfil (mínimo 1).
--    base_points guarda la base ya ajustada; el historial no cambia si después se editan los puntos.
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
  v_base  int;
  v_opt   jsonb;
  f       record;
  v_row   logs%rowtype;
begin
  if v_me is null then raise exception 'Elige tu perfil primero'; end if;
  select * into v_task from tasks where id = p_task and not archived;
  if not found then raise exception 'Tarea no disponible'; end if;
  select * into v_house from household where id = 1;
  select points_multiplier into v_pmult from profiles where id = v_me;
  v_base := v_task.points;

  if v_house.featured_task_id = p_task and v_house.featured_on = v_today then
    v_fmult := v_house.featured_multiplier; v_feat := true;
  end if;

  -- Solo se guardan respuestas válidas a campos de esta tarea.
  for f in select id, kind, options, yes_points from task_fields where task_id = p_task loop
    if p_answers ? f.id::text then
      if f.kind = 'zone' then
        if exists (select 1 from zones where id::text = p_answers->>f.id::text) then
          v_clean := v_clean || jsonb_build_object(f.id::text, p_answers->>f.id::text);
          v_zone := coalesce(v_zone, (p_answers->>f.id::text)::uuid);
        end if;
      elsif f.kind = 'yesno' then
        if jsonb_typeof(p_answers->f.id::text) = 'boolean' then
          v_clean := v_clean || jsonb_build_object(f.id::text, p_answers->f.id::text);
          if (p_answers->>f.id::text)::boolean then v_base := v_base + f.yes_points; end if;
        end if;
      elsif f.kind = 'choice' then
        select value into v_opt from jsonb_array_elements(f.options) where value->>'id' = p_answers->>f.id::text limit 1;
        if v_opt is not null then
          v_clean := v_clean || jsonb_build_object(f.id::text, v_opt->>'id');
          v_base := v_base + coalesce((v_opt->>'points')::int, 0);
        end if;
        v_opt := null;
      end if;
    end if;
  end loop;
  v_base := greatest(1, v_base);

  insert into logs(profile_id, task_id, task_name, task_icon, base_points, multiplier, points,
                   featured, zone_id, answers, note, logged_on)
  values (v_me, v_task.id, v_task.name, v_task.icon, v_base, v_fmult * v_pmult,
          greatest(1, round(v_base * v_fmult * v_pmult))::int,
          v_feat, v_zone, v_clean, nullif(left(trim(coalesce(p_note, '')), 280), ''), v_today)
  returning * into v_row;

  update devices set last_seen_at = now() where user_id = auth.uid();
  return v_row;
end $$;

revoke execute on function public.clean_options(jsonb) from public, anon, authenticated;
grant execute on function public.create_profile(text, text, text, numeric, text), public.save_task(uuid, text, text, int, jsonb),
  public.register_log(uuid, jsonb, text) to authenticated;
