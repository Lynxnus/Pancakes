-- v1.9: puntaje por cantidades (packs) y emojis. Esperado: "... ok", nunca "(bad)".
\set ON_ERROR_STOP on
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
create or replace function pg_temp.check(ok boolean, name text) returns void language plpgsql as $$
begin raise notice '%', name || case when ok then ' ok' else ' (bad)' end; end $$;
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select setup_household('Casa','Mami','#FF9600','1234') as code \gset
select create_profile('Tomi', '#58CC02', 'member', 1, '2222') is not null as tomi;

-- 1. Pack con estándar (vale 1x aunque se mande otro peso)
select save_pack(null, 'Loza', '🍽️', '[
  {"name":"Plato","weight":3},
  {"name":"Olla","weight":2.5,"curve":1.15,"max_qty":10},
  {"name":"Vaso","weight":0.5},
  {"name":"Cubiertos","weight":0.2,"curve":0.8,"control":"slider","max_qty":50}]') as pack \gset
select pg_temp.check((select weight = 1 and standard from pack_items where name = 'Plato'), 'estandar 1x');
select pg_temp.check((select count(*) = 1 from pack_items where standard), 'un solo estandar');
select pg_temp.check((select label = '¿Cuántos olla?' from pack_items where name = 'Olla'), 'pregunta por defecto');
\set plato '(select id::text from pack_items where name = ''Plato'')'
\set olla '(select id::text from pack_items where name = ''Olla'')'
\set vaso '(select id::text from pack_items where name = ''Vaso'')'

-- 2. Tarea por cantidades con ancla: 12 platos, 2 ollas, 4 vasos = 15 pts
select save_task(null, 'Lavar la loza', '🍽️', 0,
  '[{"kind":"yesno","label":"¿Secaste?","yes_points":2}]'::jsonb,
  jsonb_build_array(jsonb_build_object('pack_id', :'pack', 'scale', 99,
    'anchor', jsonb_build_object(:plato, 12, :olla, 2, :vaso, 4), 'anchor_points', 15))) as loza \gset
select pg_temp.check((select abs(scale - 15 / (12 + 2.5 * power(2, 1.15) + 2)) < 1e-9 from task_packs), 'escala desde ancla');
\set secaste '(select id::text from task_fields where label = ''¿Secaste?'')'

-- 3. Registrar: (8 + 2,5 + 3) × escala = 10,36 → +2 = 12
select pg_temp.check((select points = 12 and base_points = 12 from register_log(:'loza',
  jsonb_build_object(:secaste, true), null, jsonb_build_object(:plato, 8, :olla, 1, :vaso, 6))), 'registro con cantidades 12');
select pg_temp.check((select points = 10 from register_log(:'loza', '{}', null, jsonb_build_object(:plato, 8, :olla, 1, :vaso, 6))), 'sin extra 10');
select pg_temp.check((select (quantities->>(select id::text from pack_items where name = 'Olla'))::int = 10
  from register_log(:'loza', '{}', null, jsonb_build_object(:olla, 50, :plato, -3))), 'maximo y negativos recortados');
do $$ begin begin perform register_log((select id from tasks where name = 'Lavar la loza'), '{}', null, '{}');
  raise notice 'todo en cero (bad)'; exception when others then raise notice 'todo en cero bloqueado ok'; end; end $$;
-- Con un extra respondido sí se puede guardar sin cantidades
select pg_temp.check((select points = 2 from register_log(:'loza', jsonb_build_object(:secaste, true), null, '{}')), 'solo extra permitido');

-- 4. Destacada × multiplicador se aplican después (12,36 × 2 = 24,7 → 25)
update household set featured_task_id = :'loza', featured_on = house_today(), featured_multiplier = 2;
select pg_temp.check((select points = 25 and base_points = 12 from register_log(:'loza',
  jsonb_build_object(:secaste, true), null, jsonb_build_object(:plato, 8, :olla, 1, :vaso, 6))), 'destacada sobre el valor sin redondear');
update household set featured_task_id = null;

-- 5. Recalibrar el pack: el ancla sigue dando 15
select save_pack(:'pack', 'Loza', '🍽️', jsonb_build_array(
  jsonb_build_object('id', :plato, 'name', 'Plato'),
  jsonb_build_object('id', :olla, 'name', 'Olla', 'weight', 2.8, 'curve', 1.1, 'calibrated', true),
  jsonb_build_object('id', :vaso, 'name', 'Vaso', 'weight', 0.6))) is not null as recalibrado;
select pg_temp.check((select points = 15 from register_log(:'loza', '{}', null, jsonb_build_object(:plato, 12, :olla, 2, :vaso, 4))), 'ancla se mantiene');
select pg_temp.check((select points = 19 from register_log(:'loza', '{}', null, jsonb_build_object(:plato, 10, :olla, 5))), 'otro caso cambia 20 a 19');

-- 6. Peso ajustado en la tarea, ítem excluido y escala como número
select save_task(:'loza', 'Desocupar el secador', '🧺', 0, '[]',
  jsonb_build_array(jsonb_build_object('pack_id', :'pack', 'scale', 0.4,
    'item_weights', jsonb_build_object(:vaso, 1), 'excluded_items', jsonb_build_array(:olla)))) is not null as secador;
select pg_temp.check((select points = 12 from register_log(:'loza', '{}', null, jsonb_build_object(:plato, 20, :vaso, 10, :olla, 5))), 'ajuste y exclusion (20+10)*0.4');
select pg_temp.check((select quantities ? (select id::text from pack_items where name = 'Olla') = false from logs order by created_at desc limit 1), 'excluido no se guarda');

-- 7. Tarea simple: igual que antes y base mínima 1
select pg_temp.check((select points = (select points from tasks where name = 'Sacar la basura') from register_log((select id from tasks where name = 'Sacar la basura'))), 'tarea simple igual');
do $$ begin begin perform save_task(null, 'Mala', '🧹', 0, '[]', '[]'); raise notice 'simple con 0 (bad)';
  exception when others then raise notice 'simple con 0 bloqueado ok'; end; end $$;
do $$ begin begin perform save_task(null, 'Mala', '', 5, '[]'); raise notice 'emoji vacio (bad)';
  exception when others then raise notice 'emoji vacio bloqueado ok'; end; end $$;
do $$ begin begin perform save_task(null, 'Mala', repeat('🧹', 5), 5, '[]'); raise notice 'emoji largo (bad)';
  exception when others then raise notice 'emoji largo bloqueado ok'; end; end $$;
-- Cliente anterior (5 argumentos) no borra los packs
select save_task(:'loza', 'Desocupar el secador', '🧺', 0, '[]') is not null as cliente_viejo;
select pg_temp.check((select count(*) = 1 from task_packs), 'cliente viejo conserva packs');

-- 8. Aprobación con cantidades
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select join_household(:'code') as joined;
select enter_profile((select id from profiles where name='Tomi'), '2222') as tomi_entra;
select pg_temp.check(register_approved(:'loza', '{}', null, '1234', jsonb_build_object(:plato, 10))->>'status' = 'ok', 'aprobado con cantidades');

-- 9. Un miembro no escribe packs
do $$ begin begin perform save_pack(null, 'X', '📦', '[{"name":"a"}]'); raise notice 'miembro save_pack (bad)';
  exception when others then raise notice 'miembro save_pack bloqueado ok'; end; end $$;
do $$ begin begin insert into packs(name) values ('X'); raise notice 'insert directo (bad)';
  exception when others then raise notice 'insert directo bloqueado ok'; end; end $$;
do $$ begin begin update pack_items set weight = 9; raise notice 'update directo (bad)';
  exception when others then raise notice 'update directo bloqueado ok'; end; end $$;
do $$ begin begin perform pack_effort((select id from tasks limit 1), (select id from packs limit 1), '{}'); raise notice 'pack_effort directo (bad)';
  exception when others then raise notice 'pack_effort directo bloqueado ok'; end; end $$;
select pg_temp.check((select count(*) = 1 from packs) and (select count(*) = 4 from pack_items), 'miembro lee packs');
select pg_temp.check(jsonb_array_length(home_snapshot(current_date, current_date, current_date, current_date)->'packs') = 1, 'snapshot trae packs');

-- 10. Teléfono no vinculado no ve nada
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.check((select count(*) from packs) + (select count(*) from pack_items) + (select count(*) from task_packs) = 0, 'outsider no ve packs');
do $$ begin begin perform register_log((select id from tasks limit 1)); raise notice 'outsider registra (bad)';
  exception when others then raise notice 'outsider no registra ok'; end; end $$;

-- 11. Conversión de íconos e idempotencia (volver a aplicar la migración)
reset role;
update tasks set icon = 'dish' where name = 'Sacar la basura';
insert into tasks(name, icon, points) values ('Rara', 'rocket', 3);
\i supabase/migrations/20261214000000_cantidades.sql
select pg_temp.check((select icon = '🍽️' from tasks where name = 'Sacar la basura'), 'icono convertido');
select pg_temp.check((select icon = '⭐' from tasks where name = 'Rara'), 'icono desconocido a estrella');
select pg_temp.check((select count(*) = 0 from tasks where icon ~ '^[a-z_-]+$'), 'sin nombres antiguos');
select pg_temp.check((select count(*) = 1 from task_packs), 'reaplicar conserva datos');
