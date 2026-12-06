-- Pruebas de la v1.4: perfiles, tareas, orden, insignias, canjes y edición de registros.
-- Esperado: cada bloque DO imprime "... ok" (nunca "(bad)").
\set ON_ERROR_STOP on
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select setup_household('Casa','Mami','#FF9600','1234') as code \gset

-- 1. create_profile: admin crea miembro sin PIN, miembro con PIN y otro admin con PIN
select create_profile('Tomi', '#58CC02', 'member', 1.5, null) is not null as tomi;
select create_profile('Cata', '#1CB0F6', 'member', 1, '5555') is not null as cata;
select create_profile('Papi', '#CE82FF', 'admin', 1, '4321') is not null as papi;
do $$ begin
  if (select has_pin from profiles where name='Cata') and not (select has_pin from profiles where name='Tomi')
  then raise notice 'create_profile pin ok'; else raise notice 'create_profile pin (bad)'; end if;
end $$;
do $$ begin begin perform create_profile('X', '#58CC02', 'admin', 1, null); raise notice 'admin sin pin (bad)';
  exception when others then raise notice 'admin sin pin bloqueado ok'; end; end $$;

-- 2. INSERT directo no puede marcar has_pin ni crear admin sin PIN
insert into profiles(name, color, has_pin) values ('Falso', '#58CC02', true);
do $$ begin
  if (select has_pin from profiles where name='Falso') then raise notice 'has_pin directo (bad)'; else raise notice 'has_pin directo ignorado ok'; end if;
end $$;
do $$ begin begin insert into profiles(name, color, role) values ('Jefe', '#58CC02', 'admin'); raise notice 'admin directo (bad)';
  exception when others then raise notice 'admin directo bloqueado ok'; end; end $$;

-- 3. save_task: crear con detalles, editar (quitar uno, agregar otro), validar zona/nota únicas
select save_task(null, 'Lavar el auto', 'cart', 15,
  '[{"kind":"zone","label":"¿Dónde?"},{"kind":"yesno","label":"¿Con cera?"}]') as auto_id \gset
select count(*) as auto_fields_2 from task_fields where task_id = :'auto_id';
select save_task(:'auto_id', 'Lavar el auto', 'cart', 20,
  jsonb_build_array(
    jsonb_build_object('id', (select id from task_fields where task_id = :'auto_id' and kind='zone'), 'kind', 'zone', 'label', 'Lugar'),
    jsonb_build_object('kind', 'note', 'label', 'Nota'))) is not null as edited;
select string_agg(kind || ':' || label, ',' order by sort_order) as auto_fields_zone_note from task_fields where task_id = :'auto_id';
do $$ begin begin perform save_task(null, 'Doble', 'cart', 5, '[{"kind":"zone","label":"a"},{"kind":"zone","label":"b"}]');
  raise notice 'dos zonas (bad)'; exception when others then raise notice 'dos zonas bloqueado ok'; end; end $$;

-- 4. set_sort_order: solo catálogos permitidos
select set_sort_order('zones', array(select id from zones order by name));
select string_agg(name, ',' order by sort_order) as zonas_alfabeticas from zones;
do $$ begin begin perform set_sort_order('logs', array[]::uuid[]); raise notice 'orden logs (bad)';
  exception when others then raise notice 'orden logs bloqueado ok'; end; end $$;

-- 5. Un miembro no puede administrar
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select join_household(:'code') as joined;
select enter_profile((select id from profiles where name='Tomi')) as tomi;
-- desde v1.5 un miembro puede crear miembros, pero no administradores
do $$ begin begin perform create_profile('Y', '#58CC02', 'admin', 1, '1111'); raise notice 'miembro crea admin (bad)';
  exception when others then raise notice 'miembro crea admin bloqueado ok'; end; end $$;
do $$ begin begin perform save_task(null, 'Y', 'cart', 5); raise notice 'miembro crea tarea (bad)';
  exception when others then raise notice 'miembro crea tarea bloqueado ok'; end; end $$;
do $$ begin begin perform set_sort_order('tasks', array[]::uuid[]); raise notice 'miembro ordena (bad)';
  exception when others then raise notice 'miembro ordena bloqueado ok'; end; end $$;

-- 6. Insignias y canje: Tomi registra y canjea
select count(*) as badges_12 from jsonb_array_elements(my_badges());
select (my_badges()->0->>'earned')::boolean as primera_antes;
select points from register_log((select id from tasks where name='Sacar la basura'));
select points from register_log((select id from tasks where name='Lavar el auto'));
select (my_badges()->0->>'earned')::boolean as primera_despues;
update rewards set cost = 20 where name = 'Elegir la película';  -- miembro: no cambia nada
select cost as pelicula_120 from rewards where name = 'Elegir la película';
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
update rewards set cost = 20 where name = 'Elegir la película';
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select reward_name, cost from redeem_reward((select id from rewards where name='Elegir la película'));
select total, spent, available from profile_points() where profile_id = me();
select (select e->>'earned' from jsonb_array_elements(my_badges()) e where e->>'id' = 'reward') as primer_premio;

-- 7. Admin corrige los puntos de un registro: los totales se ajustan
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
update logs set points = 1 where task_name = 'Lavar el auto';
select total as tomi_total_ajustado from profile_points() where profile_id = (select id from profiles where name='Tomi');
delete from redemptions where profile_id = (select id from profiles where name='Tomi');
select spent as tomi_spent_0 from profile_points() where profile_id = (select id from profiles where name='Tomi');

-- 8. Teléfono no vinculado no ve nada
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select my_badges() as outsider_badges;
select count(*) as outsider_rewards from rewards;
do $$ begin begin perform save_task(null, 'Z', 'cart', 5); raise notice 'outsider crea tarea (bad)';
  exception when others then raise notice 'outsider crea tarea bloqueado ok'; end; end $$;
