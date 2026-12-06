-- =====================================================================
-- Pancakes · v1.7: el PIN se pide una sola vez por teléfono
--   Al entrar con PIN, el teléfono queda como "de confianza" para ese perfil
--   y después entra sin PIN. Si el PIN cambia, los demás teléfonos vuelven a
--   pedirlo. La administración y la aprobación siguen pidiendo PIN siempre.
-- Idempotente. Ejecutar ANTES de publicar la v1.7.
-- =====================================================================

create table if not exists public.device_trust (
  user_id    uuid not null references public.devices(user_id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, profile_id)
);
alter table public.device_trust enable row level security;   -- sin políticas: solo por funciones
revoke all on public.device_trust from anon, authenticated;

-- Devuelve 'ok' | 'need_pin' (sin PIN y sin confianza; no cuenta como fallo) | 'wrong_pin' | 'locked'
create or replace function public.enter_profile(p_profile uuid, p_pin text default null) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_prof profiles%rowtype;
  v_sec  profile_secret%rowtype;
begin
  if not is_device() then raise exception 'Dispositivo no vinculado'; end if;
  select * into v_prof from profiles where id = p_profile and not archived;
  if not found then raise exception 'Perfil no encontrado'; end if;

  if v_prof.has_pin and not exists (select 1 from device_trust where user_id = auth.uid() and profile_id = p_profile) then
    if p_pin is null then return 'need_pin'; end if;
    select * into v_sec from profile_secret where profile_id = p_profile for update;
    if v_sec.locked_until is not null and v_sec.locked_until > now() then
      return 'locked';
    end if;
    if v_sec.pin_hash is null or crypt(p_pin, v_sec.pin_hash) <> v_sec.pin_hash then
      update profile_secret
         set failed_count = failed_count + 1,
             locked_until = case when failed_count + 1 >= 5 then now() + interval '60 seconds' else null end
       where profile_id = p_profile;
      return 'wrong_pin';
    end if;
    update profile_secret set failed_count = 0, locked_until = null where profile_id = p_profile;
    insert into device_trust(user_id, profile_id) values (auth.uid(), p_profile) on conflict do nothing;
  end if;

  update devices set active_profile_id = p_profile, last_seen_at = now() where user_id = auth.uid();
  return 'ok';
end $$;

-- Volver a pedir el PIN de un perfil en este teléfono.
create or replace function public.forget_profile_here(p_profile uuid) returns void
language sql security definer set search_path = public as $$
  delete from device_trust where user_id = auth.uid() and profile_id = p_profile;
$$;

-- Si cambia (o se quita) el PIN, los otros teléfonos pierden la confianza.
create or replace function public.reset_trust_on_pin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' or new.pin_hash is distinct from old.pin_hash then
    delete from device_trust
     where profile_id = coalesce(new.profile_id, old.profile_id)
       and user_id is distinct from auth.uid();
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists reset_trust_on_pin on public.profile_secret;
create trigger reset_trust_on_pin after update or delete on public.profile_secret
  for each row execute function public.reset_trust_on_pin();

revoke execute on function public.reset_trust_on_pin() from public, anon, authenticated;
grant execute on function public.enter_profile(uuid, text), public.forget_profile_here(uuid) to authenticated;
