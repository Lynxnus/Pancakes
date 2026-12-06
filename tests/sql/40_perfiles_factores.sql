-- v1.5: crear perfiles sin ser admin y preguntas que cambian el puntaje. Esperado: "... ok", nunca "(bad)".
\set ON_ERROR_STOP on
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select setup_household('Casa','Mami','#FF9600','1234') as code \gset

-- 1. Teléfono vinculado sin perfil abierto crea un miembro: el multiplicador queda en x1
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select join_household(:'code') as joined;
select create_profile('Tomi', '#58CC02', 'member', 3, null) is not null as tomi;
select points_multiplier as tomi_mult_1 from profiles where name = 'Tomi';
do $$ begin begin perform create_profile('tomi ', '#58CC02'); raise notice 'nombre repetido (bad)';
  exception when others then raise notice 'nombre repetido bloqueado ok'; end; end $$;
do $$ begin begin perform create_profile('Jefe', '#58CC02', 'admin', 1, '1111'); raise notice 'no admin crea admin (bad)';
  exception when others then raise notice 'no admin crea admin bloqueado ok'; end; end $$;
select create_profile('Cata', '#1CB0F6', 'member', 1, '5555') is not null as cata_con_pin;
select enter_profile((select id from profiles where name='Cata'), '5555') as cata_entra;

-- 2. Teléfono no vinculado no puede crear perfiles
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
do $$ begin begin perform create_profile('Intruso', '#58CC02'); raise notice 'outsider crea perfil (bad)';
  exception when others then raise notice 'outsider crea perfil bloqueado ok'; end; end $$;

-- 3. Admin define preguntas con puntaje
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select save_task(null, 'Sacar bolsas', 'trash', 10, '[
  {"kind":"choice","label":"¿Cuántas bolsas?","options":[{"label":"Una","points":0},{"label":"Dos","points":5},{"label":"Tres o más","points":10}]},
  {"kind":"yesno","label":"¿Pusiste bolsa nueva?","yes_points":3}]') as tid \gset
select jsonb_array_length(options) as opciones_3 from task_fields where task_id = :'tid' and kind = 'choice';
do $$ begin begin perform save_task(null, 'Mala', 'trash', 5, '[{"kind":"choice","label":"x","options":[{"label":"Sola","points":1}]}]');
  raise notice 'choice con 1 opción (bad)'; exception when others then raise notice 'choice con 1 opción bloqueado ok'; end; end $$;

-- 4. Registrar: 10 + 10 (tres) + 3 (sí) = 23; con respuestas inválidas, solo la base
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select base_points, points as puntos_23 from register_log(:'tid', jsonb_build_object(
  (select id::text from task_fields where task_id = :'tid' and kind='choice'),
  (select o->>'id' from task_fields f, jsonb_array_elements(f.options) o where f.task_id = :'tid' and o->>'label' = 'Tres o más'),
  (select id::text from task_fields where task_id = :'tid' and kind='yesno'), true));
select points as puntos_10 from register_log(:'tid', jsonb_build_object(
  (select id::text from task_fields where task_id = :'tid' and kind='choice'), 'no-existe',
  (select id::text from task_fields where task_id = :'tid' and kind='yesno'), false));
-- 5. Un miembro no puede cambiar las preguntas
update task_fields set yes_points = 999;  -- RLS: 0 filas
select max(yes_points) as yes_sigue_3 from task_fields;
