-- =====================================================================
-- Pancakes · protecciones (v1.3.1)
-- Los triggers corren también desde el Table Editor de Supabase, que se
-- salta las reglas de la app. Evitan dejar la casa sin forma de entrar.
-- =====================================================================

-- No se puede borrar al último administrador.
create or replace function public.guard_profile_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'admin' and not old.archived
     and not exists (select 1 from profiles where role = 'admin' and not archived and id <> old.id) then
    raise exception 'No se puede borrar al último administrador. Crea otro administrador primero.';
  end if;
  return old;
end $$;
drop trigger if exists profiles_guard_delete on public.profiles;
create trigger profiles_guard_delete before delete on public.profiles
  for each row execute function public.guard_profile_delete();

-- No se puede borrar el PIN de un perfil que lo usa (quedaría imposible entrar).
-- Para quitar un PIN se usa set_profile_pin(perfil, null). Si se borra el perfil completo, sí se permite.
create or replace function public.guard_secret_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from profiles where id = old.profile_id and has_pin) then
    raise exception 'Ese perfil usa PIN: cámbialo o quítalo con set_profile_pin, no borres la fila.';
  end if;
  return old;
end $$;
drop trigger if exists secret_guard_delete on public.profile_secret;
create trigger secret_guard_delete before delete on public.profile_secret
  for each row execute function public.guard_secret_delete();

revoke execute on function public.guard_profile_delete(), public.guard_secret_delete() from public, anon, authenticated;
