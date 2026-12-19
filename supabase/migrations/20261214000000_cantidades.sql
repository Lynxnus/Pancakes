-- =====================================================================
-- Pancakes · v1.9: puntaje por cantidades (packs) y emojis en las tareas
--
--   Pack: catálogo reutilizable de ítems que se cuentan al registrar
--   ("Loza": plato, olla, vaso...). El ítem estándar vale 1x; los demás tienen
--   un peso (proporción de esfuerzo) y una curvatura (exponente).
--   Cada tarea que usa un pack fija su propia escala (puntos por unidad de
--   esfuerzo), puede excluir ítems y ajustar pesos solo para ella.
--
--   puntos = base + Σ_packs escala × Σ_ítems peso × cantidad^curvatura + extras Sí/No y opciones
--   luego × destacada × multiplicador del perfil, redondeo, mínimo 1.
--   Todo en double precision (igual que el cliente, predictPoints).
--
--   Los íconos de tareas pasan a emoji (texto). Los registros antiguos
--   conservan su copia: el cliente traduce los nombres viejos al mostrarlos.
--
-- Idempotente. Ejecutar ANTES de publicar la v1.9.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------
create table if not exists public.packs (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 30),
  icon       text not null default '📦' check (octet_length(icon) between 1 and 16),
  sort_order int  not null default 0,
  archived   boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.pack_items (
  id         uuid primary key default gen_random_uuid(),
  pack_id    uuid not null references public.packs(id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 30),
  label      text not null check (length(trim(label)) between 1 and 60),
  standard   boolean not null default false,
  weight     double precision not null default 1 check (weight > 0 and weight <= 1000),
  curve      double precision not null default 1 check (curve between 0.3 and 3),
  max_qty    int  not null default 20 check (max_qty between 1 and 1000),
  control    text not null default 'stepper' check (control in ('stepper', 'slider')),
  calibrated boolean not null default false,
  sort_order int  not null default 0,
  archived   boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists pack_items_pack_idx on public.pack_items(pack_id);
-- Un solo estándar por pack, y vale 1x.
create unique index if not exists pack_items_one_standard on public.pack_items(pack_id) where standard;
alter table public.pack_items drop constraint if exists pack_items_standard_weight;
alter table public.pack_items add constraint pack_items_standard_weight check (not standard or weight = 1);

create table if not exists public.task_packs (
  task_id       uuid not null references public.tasks(id) on delete cascade,
  pack_id       uuid not null references public.packs(id) on delete restrict,
  scale         double precision not null default 1 check (scale >= 0 and scale <= 1000),
  anchor        jsonb,                         -- {"<item_id>": cantidad} o null si la escala es un número
  anchor_points int check (anchor_points between 1 and 1000),
  item_weights  jsonb not null default '{}'::jsonb,  -- {"<item_id>": peso} solo para esta tarea
  excluded_items jsonb not null default '[]'::jsonb,  -- ["<item_id>", ...] ítems que esta tarea no cuenta
  sort_order    int not null default 0,
  primary key (task_id, pack_id)
);
create index if not exists task_packs_pack_idx on public.task_packs(pack_id);

alter table public.logs add column if not exists quantities jsonb not null default '{}'::jsonb;

-- Una tarea por cantidades puede tener base 0.
alter table public.tasks drop constraint if exists tasks_points_check;
alter table public.tasks add constraint tasks_points_check check (points between 0 and 1000);

-- ---------------------------------------------------------------------
-- 2. Lectura con RLS; escritura solo por RPC (save_pack, save_task)
-- ---------------------------------------------------------------------
alter table public.packs      enable row level security;
alter table public.pack_items enable row level security;
alter table public.task_packs enable row level security;
drop policy if exists packs_read      on public.packs;
drop policy if exists pack_items_read on public.pack_items;
drop policy if exists task_packs_read on public.task_packs;
create policy packs_read      on public.packs      for select to authenticated using ((select is_device()));
create policy pack_items_read on public.pack_items for select to authenticated using ((select is_device()));
create policy task_packs_read on public.task_packs for select to authenticated using ((select is_device()));
revoke insert, update, delete on public.packs, public.pack_items, public.task_packs from anon, authenticated;
grant select on public.packs, public.pack_items, public.task_packs to authenticated;

-- ---------------------------------------------------------------------
-- 3. Esfuerzo de un pack en una tarea para unas cantidades
--    (también fija las cantidades limpias: enteros 0..máximo de ítems vigentes)
-- ---------------------------------------------------------------------
create or replace function public.pack_effort(p_task uuid, p_pack uuid, p_q jsonb, p_weights jsonb default null, p_excluded jsonb default null)
returns double precision
language plpgsql stable set search_path = public as $$
declare
  tp   task_packs%rowtype;
  it   record;
  q    int;
  w    double precision;
  s    double precision := 0;
  v_w  jsonb;
  v_ex jsonb;
begin
  select * into tp from task_packs where task_id = p_task and pack_id = p_pack;
  v_w  := coalesce(p_weights, tp.item_weights, '{}'::jsonb);
  v_ex := coalesce(p_excluded, tp.excluded_items, '[]'::jsonb);
  for it in select id, weight, curve, max_qty from pack_items where pack_id = p_pack and not archived order by standard desc, sort_order, id loop
    if v_ex ? it.id::text then continue; end if;
    q := least(greatest(coalesce(floor((p_q->>it.id::text)::numeric)::int, 0), 0), it.max_qty);
    if q > 0 then
      w := coalesce((v_w->>it.id::text)::double precision, it.weight);
      s := s + w * power(q::double precision, it.curve);
    end if;
  end loop;
  return s;
end $$;

-- ---------------------------------------------------------------------
-- 4. Núcleo de registro con cantidades
-- ---------------------------------------------------------------------
drop function if exists public.register_log(uuid, jsonb, text);
drop function if exists public.register_approved(uuid, jsonb, text, text);
drop function if exists public.insert_log_core(uuid, jsonb, text, uuid);

create or replace function public.insert_log_core(p_task uuid, p_answers jsonb, p_note text, p_approver uuid, p_quantities jsonb)
returns public.logs
language plpgsql security definer set search_path = public as $$
declare
  v_me    uuid := me();
  v_task  tasks%rowtype;
  v_house household%rowtype;
  v_pmult double precision;
  v_fmult double precision := 1;
  v_feat  boolean := false;
  v_zone  uuid;
  v_today date := house_today();
  v_clean jsonb := '{}'::jsonb;
  v_qty   jsonb := '{}'::jsonb;
  v_extra int := 0;
  v_packs double precision := 0;
  v_has_packs boolean := false;
  v_raw   double precision;
  v_opt   jsonb;
  f       record;
  tp      record;
  it      record;
  q       int;
  v_row   logs%rowtype;
begin
  if v_me is null then raise exception 'Elige tu perfil primero'; end if;
  select * into v_task from tasks where id = p_task and not archived;
  if not found then raise exception 'Tarea no disponible'; end if;
  select * into v_house from household where id = 1;
  select points_multiplier into v_pmult from profiles where id = v_me;
  p_answers := coalesce(p_answers, '{}'::jsonb);
  p_quantities := case when jsonb_typeof(p_quantities) = 'object' then p_quantities else '{}'::jsonb end;

  if v_house.featured_task_id = p_task and v_house.featured_on = v_today then
    v_fmult := v_house.featured_multiplier; v_feat := true;
  end if;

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
          if (p_answers->>f.id::text)::boolean then v_extra := v_extra + f.yes_points; end if;
        end if;
      elsif f.kind = 'choice' then
        select value into v_opt from jsonb_array_elements(f.options) where value->>'id' = p_answers->>f.id::text limit 1;
        if v_opt is not null then
          v_clean := v_clean || jsonb_build_object(f.id::text, v_opt->>'id');
          v_extra := v_extra + coalesce((v_opt->>'points')::int, 0);
        end if;
        v_opt := null;
      end if;
    end if;
  end loop;

  -- Cantidades: solo ítems vigentes de los packs de la tarea, enteros entre 0 y el máximo.
  for tp in select * from task_packs where task_id = p_task order by sort_order loop
    v_has_packs := true;
    for it in select id, max_qty from pack_items where pack_id = tp.pack_id and not archived loop
      if tp.excluded_items ? it.id::text then continue; end if;
      if jsonb_typeof(p_quantities->it.id::text) = 'number' then
        q := least(greatest(floor((p_quantities->>it.id::text)::numeric)::int, 0), it.max_qty);
        if q > 0 then v_qty := v_qty || jsonb_build_object(it.id::text, q); end if;
      end if;
    end loop;
    v_packs := v_packs + tp.scale * pack_effort(p_task, tp.pack_id, v_qty);
  end loop;

  if v_has_packs and v_qty = '{}'::jsonb and v_task.points = 0 and v_extra = 0 then
    raise exception 'Indica al menos una cantidad';
  end if;

  v_raw := greatest(1, v_task.points + v_packs + v_extra);

  insert into logs(profile_id, task_id, task_name, task_icon, base_points, multiplier, points,
                   featured, zone_id, answers, quantities, note, logged_on, approved_by)
  values (v_me, v_task.id, v_task.name, v_task.icon,
          greatest(1, round(v_raw::numeric))::int, v_fmult * v_pmult,
          greatest(1, round((v_raw * v_fmult * v_pmult)::numeric))::int,
          v_feat, v_zone, v_clean, v_qty, nullif(left(trim(coalesce(p_note, '')), 280), ''), v_today, p_approver)
  returning * into v_row;

  update devices set last_seen_at = now() where user_id = auth.uid();
  return v_row;
end $$;

create or replace function public.register_log(p_task uuid, p_answers jsonb default '{}'::jsonb, p_note text default null,
                                               p_quantities jsonb default '{}'::jsonb)
returns public.logs
language plpgsql security definer set search_path = public as $$
begin
  if (select approval_required from household where id = 1) then
    raise exception 'Este registro necesita aprobación de otra persona';
  end if;
  return insert_log_core(p_task, p_answers, p_note, null, p_quantities);
end $$;

create or replace function public.register_approved(p_task uuid, p_answers jsonb, p_note text, p_pin text,
                                                    p_quantities jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me  uuid := me();
  v_dev devices%rowtype;
  v_approver uuid;
  v_row logs%rowtype;
begin
  if v_me is null then raise exception 'Elige tu perfil primero'; end if;
  select * into v_dev from devices where user_id = auth.uid();
  if v_dev.approval_locked_until is not null and v_dev.approval_locked_until > now() then
    return jsonb_build_object('status', 'locked');
  end if;

  if coalesce(p_pin, '') ~ '^[0-9]{4}$' then
    select p.id into v_approver
      from profiles p join profile_secret s on s.profile_id = p.id
     where not p.archived and p.id <> v_me and s.pin_hash is not null
       and s.pin_hash = crypt(p_pin, s.pin_hash)
     order by p.sort_order, p.created_at
     limit 1;
  end if;

  if v_approver is null then
    update devices
       set approval_failed = approval_failed + 1,
           approval_locked_until = case when approval_failed + 1 >= 5 then now() + interval '60 seconds' else null end
     where user_id = auth.uid();
    return jsonb_build_object('status', 'wrong_pin');
  end if;

  update devices set approval_failed = 0, approval_locked_until = null where user_id = auth.uid();
  v_row := insert_log_core(p_task, p_answers, p_note, v_approver, p_quantities);
  return jsonb_build_object('status', 'ok', 'log', to_jsonb(v_row));
end $$;

-- ---------------------------------------------------------------------
-- 5. Escala desde el ancla: escala = puntos del ejemplo / esfuerzo del ejemplo
-- ---------------------------------------------------------------------
create or replace function public.refresh_anchored_scales(p_pack uuid) returns void
language plpgsql security definer set search_path = public as $$
declare tp record; e double precision;
begin
  for tp in select * from task_packs where pack_id = p_pack and anchor is not null and anchor_points is not null loop
    e := pack_effort(tp.task_id, tp.pack_id, tp.anchor);
    if e > 0 then
      update task_packs set scale = least(1000, tp.anchor_points / e)
       where task_id = tp.task_id and pack_id = tp.pack_id;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 6. Guardar un pack con sus ítems (crear, editar, archivar, calibrar)
--   p_items: [{"id"?, "name", "label", "weight", "curve", "max_qty", "control", "archived", "calibrated"}]
--   El primer ítem de un pack nuevo es el estándar. El estándar no se archiva y vale 1x.
--   Los ítems no se borran: los que faltan en la lista quedan como están.
-- ---------------------------------------------------------------------
create or replace function public.save_pack(p_pack uuid, p_name text, p_icon text, p_items jsonb, p_archived boolean default false)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id  uuid := p_pack;
  e     jsonb;
  i     int := 0;
  v_iid uuid;
  v_std boolean;
begin
  if not is_admin() then raise exception 'Solo el administrador'; end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then raise exception 'Ítems no válidos'; end if;
  if length(trim(coalesce(p_name, ''))) not between 1 and 30 then raise exception 'El nombre del pack debe tener entre 1 y 30 caracteres'; end if;
  if octet_length(coalesce(p_icon, '')) not between 1 and 16 then raise exception 'Emoji no válido'; end if;

  if v_id is null then
    if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then raise exception 'Un pack necesita al menos un ítem'; end if;
    insert into packs(name, icon, sort_order) values (trim(p_name), p_icon, coalesce((select max(sort_order) + 1 from packs), 0))
    returning id into v_id;
  else
    update packs set name = trim(p_name), icon = p_icon, archived = coalesce(p_archived, false) where id = v_id;
    if not found then raise exception 'Pack no encontrado'; end if;
  end if;

  for e in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if length(trim(coalesce(e->>'name', ''))) not between 1 and 30 then raise exception 'Cada ítem necesita un nombre (hasta 30 caracteres)'; end if;
    v_iid := nullif(e->>'id', '')::uuid;
    if v_iid is not null and exists (select 1 from pack_items where id = v_iid and pack_id = v_id) then
      select standard into v_std from pack_items where id = v_iid;
      update pack_items set
        name = trim(e->>'name'),
        label = coalesce(nullif(trim(e->>'label'), ''), '¿Cuántos ' || lower(trim(e->>'name')) || '?'),
        weight = case when v_std then 1 else coalesce((e->>'weight')::double precision, weight) end,
        curve = coalesce((e->>'curve')::double precision, curve),
        max_qty = coalesce((e->>'max_qty')::int, max_qty),
        control = coalesce(nullif(e->>'control', ''), control),
        calibrated = coalesce((e->>'calibrated')::boolean, calibrated),
        archived = case when v_std then false else coalesce((e->>'archived')::boolean, archived) end,
        sort_order = i
      where id = v_iid;
    else
      v_std := not exists (select 1 from pack_items where pack_id = v_id and standard);
      insert into pack_items(pack_id, name, label, standard, weight, curve, max_qty, control, calibrated, sort_order)
      values (v_id, trim(e->>'name'),
              coalesce(nullif(trim(e->>'label'), ''), '¿Cuántos ' || lower(trim(e->>'name')) || '?'),
              v_std, case when v_std then 1 else coalesce((e->>'weight')::double precision, 1) end,
              coalesce((e->>'curve')::double precision, 1), coalesce((e->>'max_qty')::int, 20),
              coalesce(nullif(e->>'control', ''), 'stepper'), coalesce((e->>'calibrated')::boolean, false), i);
    end if;
    i := i + 1;
  end loop;

  perform refresh_anchored_scales(v_id);
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 7. save_task con packs y emoji
--   p_packs: null = no tocar los packs de la tarea (clientes anteriores);
--            [] o lista = reemplazar: [{"pack_id", "scale", "anchor", "anchor_points", "item_weights", "excluded_items"}]
--   Sin packs, el puntaje base va de 1 a 1000; con packs puede ser 0.
-- ---------------------------------------------------------------------
drop function if exists public.save_task(uuid, text, text, int, jsonb);

create or replace function public.save_task(
  p_task uuid, p_name text, p_icon text, p_points int, p_fields jsonb default '[]'::jsonb, p_packs jsonb default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id   uuid := p_task;
  f      jsonb;
  i      int := 0;
  v_fid  uuid;
  v_opts jsonb;
  v_yes  int;
  v_np   int;
  e      double precision;
begin
  if not is_admin() then raise exception 'Solo el administrador'; end if;
  if jsonb_typeof(coalesce(p_fields, '[]'::jsonb)) <> 'array' then raise exception 'Detalles no válidos'; end if;
  if p_packs is not null and jsonb_typeof(p_packs) <> 'array' then raise exception 'Packs no válidos'; end if;
  if octet_length(coalesce(p_icon, '')) not between 1 and 16 then raise exception 'Emoji no válido'; end if;
  if (select count(*) from jsonb_array_elements(p_fields) x where x->>'kind' = 'zone') > 1 then
    raise exception 'Solo puede haber una pregunta de zona por tarea';
  end if;
  if (select count(*) from jsonb_array_elements(p_fields) x where x->>'kind' = 'note') > 1 then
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
     and id not in (select (x->>'id')::uuid from jsonb_array_elements(p_fields) x where nullif(x->>'id', '') is not null);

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

  if p_packs is not null then
    delete from task_packs where task_id = v_id
      and pack_id not in (select (x->>'pack_id')::uuid from jsonb_array_elements(p_packs) x);
    i := 0;
    for f in select value from jsonb_array_elements(p_packs) loop
      if not exists (select 1 from packs where id = (f->>'pack_id')::uuid) then raise exception 'Pack no encontrado'; end if;
      insert into task_packs(task_id, pack_id, scale, anchor, anchor_points, item_weights, excluded_items, sort_order)
      values (v_id, (f->>'pack_id')::uuid, coalesce((f->>'scale')::double precision, 1),
              case when jsonb_typeof(f->'anchor') = 'object' then f->'anchor' end,
              case when jsonb_typeof(f->'anchor') = 'object' then (f->>'anchor_points')::int end,
              case when jsonb_typeof(f->'item_weights') = 'object' then f->'item_weights' else '{}'::jsonb end,
              case when jsonb_typeof(f->'excluded_items') = 'array' then f->'excluded_items' else '[]'::jsonb end, i)
      on conflict (task_id, pack_id) do update set
        scale = excluded.scale, anchor = excluded.anchor, anchor_points = excluded.anchor_points,
        item_weights = excluded.item_weights, excluded_items = excluded.excluded_items, sort_order = excluded.sort_order;
      -- Con ancla, la escala la calcula el servidor (misma fórmula que el cliente).
      if jsonb_typeof(f->'anchor') = 'object' then
        e := pack_effort(v_id, (f->>'pack_id')::uuid, f->'anchor');
        if e <= 0 then raise exception 'El ejemplo necesita al menos una cantidad'; end if;
        update task_packs set scale = least(1000, anchor_points / e) where task_id = v_id and pack_id = (f->>'pack_id')::uuid;
      end if;
      i := i + 1;
    end loop;
  end if;

  select count(*) into v_np from task_packs where task_id = v_id;
  if v_np = 0 and coalesce(p_points, 0) not between 1 and 1000 then raise exception 'El puntaje debe estar entre 1 y 1000'; end if;
  if v_np > 0 and coalesce(p_points, -1) not between 0 and 1000 then raise exception 'La base debe estar entre 0 y 1000'; end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 8. Emojis: convertir los nombres de íconos de las tareas
-- ---------------------------------------------------------------------
alter table public.tasks alter column icon set default '🧹';
update public.tasks t set icon = m.emoji
  from (values ('dish', '🍽️'), ('broom', '🧹'), ('trash', '🗑️'), ('table', '🪑'), ('laundry', '🧺'),
               ('bed', '🛏️'), ('leaf', '🪴'), ('pot', '🍳'), ('dog', '🐕'), ('window', '🪟'),
               ('bath', '🛁'), ('cart', '🛒'), ('spray', '🧴'), ('home', '🏠'), ('star', '⭐')) as m(name, emoji)
 where t.icon = m.name;
-- Cualquier otro nombre antiguo (solo letras ASCII) pasa a un emoji genérico.
update public.tasks set icon = '⭐' where icon ~ '^[a-z_-]+$';
alter table public.tasks drop constraint if exists tasks_icon_check;
alter table public.tasks add constraint tasks_icon_check check (octet_length(icon) between 1 and 16) not valid;

-- ---------------------------------------------------------------------
-- 9. home_snapshot con packs y los packs de cada tarea
-- ---------------------------------------------------------------------
create or replace function public.home_snapshot(p_week_from date, p_week_to date, p_month_from date, p_month_to date)
returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'household', (select to_jsonb(h) from household h where id = 1),
    'active_profile_id', (select active_profile_id from devices where user_id = auth.uid()),
    'profiles', coalesce((select jsonb_agg(to_jsonb(p) order by p.sort_order, p.created_at) from profiles p where not p.archived), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object(
                'task_fields', coalesce((select jsonb_agg(to_jsonb(f) order by f.sort_order) from task_fields f where f.task_id = t.id), '[]'::jsonb),
                'task_packs', coalesce((select jsonb_agg(to_jsonb(tp) order by tp.sort_order) from task_packs tp where tp.task_id = t.id), '[]'::jsonb))
              order by t.sort_order, t.created_at) from tasks t where not t.archived), '[]'::jsonb),
    'packs', coalesce((select jsonb_agg(to_jsonb(k) || jsonb_build_object('items',
                coalesce((select jsonb_agg(to_jsonb(it) order by it.standard desc, it.sort_order, it.id) from pack_items it where it.pack_id = k.id), '[]'::jsonb))
              order by k.sort_order, k.created_at) from packs k), '[]'::jsonb),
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
-- 10. Tiempo real y permisos
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['packs', 'pack_items', 'task_packs'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

revoke execute on function public.insert_log_core(uuid, jsonb, text, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.pack_effort(uuid, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.refresh_anchored_scales(uuid) from public, anon, authenticated;
revoke execute on function
  public.register_log(uuid, jsonb, text, jsonb), public.register_approved(uuid, jsonb, text, text, jsonb),
  public.save_pack(uuid, text, text, jsonb, boolean), public.save_task(uuid, text, text, int, jsonb, jsonb)
from public, anon;
grant execute on function
  public.register_log(uuid, jsonb, text, jsonb), public.register_approved(uuid, jsonb, text, text, jsonb),
  public.save_pack(uuid, text, text, jsonb, boolean), public.save_task(uuid, text, text, int, jsonb, jsonb),
  public.home_snapshot(date, date, date, date)
to authenticated;
