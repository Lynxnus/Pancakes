-- =====================================================================
-- Pancakes · v1.6: aprobación de registros (opcional, la activa el admin)
--   Con household.approval_required = true, un registro solo se guarda si
--   OTRA persona escribe su PIN en el teléfono (no se elige usuario: el
--   servidor busca a quién pertenece). No hay registros pendientes ni rechazo:
--   o se aprueba en el momento, o no se guarda.
--   5 PIN incorrectos seguidos bloquean la aprobación en ese teléfono 60 s.
-- Idempotente. Ejecutar ANTES de publicar la v1.6.
-- =====================================================================

alter table public.household add column if not exists approval_required boolean not null default false;
alter table public.logs add column if not exists approved_by uuid references public.profiles(id) on delete set null;
alter table public.devices add column if not exists approval_failed int not null default 0;
alter table public.devices add column if not exists approval_locked_until timestamptz;

-- Núcleo común (antes era el cuerpo de register_log). No se expone por la API.
create or replace function public.insert_log_core(p_task uuid, p_answers jsonb, p_note text, p_approver uuid)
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
  p_answers := coalesce(p_answers, '{}'::jsonb);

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
                   featured, zone_id, answers, note, logged_on, approved_by)
  values (v_me, v_task.id, v_task.name, v_task.icon, v_base, v_fmult * v_pmult,
          greatest(1, round(v_base * v_fmult * v_pmult))::int,
          v_feat, v_zone, v_clean, nullif(left(trim(coalesce(p_note, '')), 280), ''), v_today, p_approver)
  returning * into v_row;

  update devices set last_seen_at = now() where user_id = auth.uid();
  return v_row;
end $$;

-- Registro sin aprobación: solo si la casa no la exige.
create or replace function public.register_log(p_task uuid, p_answers jsonb default '{}'::jsonb, p_note text default null)
returns public.logs
language plpgsql security definer set search_path = public as $$
begin
  if (select approval_required from household where id = 1) then
    raise exception 'Este registro necesita aprobación de otra persona';
  end if;
  return insert_log_core(p_task, p_answers, p_note, null);
end $$;

-- Registro aprobado: busca un perfil activo, distinto del propio, cuyo PIN coincida.
-- Devuelve {"status": "ok", "log": {...}} | {"status": "wrong_pin"} | {"status": "locked"}.
-- No lanza error ante un PIN incorrecto para que el contador de intentos quede guardado.
create or replace function public.register_approved(p_task uuid, p_answers jsonb, p_note text, p_pin text)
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
  v_row := insert_log_core(p_task, p_answers, p_note, v_approver);
  return jsonb_build_object('status', 'ok', 'log', to_jsonb(v_row));
end $$;

revoke execute on function public.insert_log_core(uuid, jsonb, text, uuid) from public, anon, authenticated;
revoke execute on function public.register_approved(uuid, jsonb, text, text) from public, anon;
grant execute on function public.register_log(uuid, jsonb, text), public.register_approved(uuid, jsonb, text, text) to authenticated;
