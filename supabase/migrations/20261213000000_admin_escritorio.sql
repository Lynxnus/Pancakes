-- =====================================================================
-- Pancakes · v1.8: datos para la administración en escritorio
--   admin_overview(): conteos que las tablas del panel muestran sin recorrer
--   registros en el teléfono: usos de cada tarea (30 días), registros por zona
--   y en cuántos teléfonos entra cada perfil sin PIN. Solo administración.
-- Idempotente. Ejecutar ANTES de publicar la v1.8.
-- =====================================================================

create index if not exists logs_zone_idx on public.logs(zone_id);

create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Solo el administrador'; end if;
  return jsonb_build_object(
    'task_uses', coalesce((select jsonb_object_agg(task_id, n) from (
        select task_id, count(*) n from logs
         where task_id is not null and logged_on >= house_today() - 29 group by task_id) x), '{}'::jsonb),
    'zone_uses', coalesce((select jsonb_object_agg(zone_id, n) from (
        select zone_id, count(*) n from logs where zone_id is not null group by zone_id) x), '{}'::jsonb),
    'trusted_devices', coalesce((select jsonb_object_agg(profile_id, n) from (
        select profile_id, count(*) n from device_trust group by profile_id) x), '{}'::jsonb)
  );
end $$;

revoke execute on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;
