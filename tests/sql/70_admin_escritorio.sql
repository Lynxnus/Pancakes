-- v1.8: admin_overview. Esperado: "... ok", nunca "(bad)".
\set ON_ERROR_STOP on
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select setup_household('Casa','Mami','#FF9600','1234') as code \gset
select create_profile('Tomi', '#58CC02', 'member', 1, '2222') is not null as tomi;
select points > 0 as reg from register_log((select id from tasks where name = 'Sacar la basura'));
select points > 0 as reg2 from register_log((select id from tasks where name = 'Sacar la basura'));
do $$ declare o jsonb := admin_overview(); begin
  if (o->'task_uses'->>(select id::text from tasks where name='Sacar la basura'))::int = 2 then raise notice 'usos tarea ok'; else raise notice 'usos tarea (bad): %', o; end if;
end $$;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select join_household(:'code') as joined;
select enter_profile((select id from profiles where name='Tomi'), '2222') as tomi_entra;
do $$ begin begin perform admin_overview(); raise notice 'miembro ve overview (bad)';
  exception when others then raise notice 'miembro bloqueado ok'; end; end $$;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ begin
  if (admin_overview()->'trusted_devices'->>(select id::text from profiles where name='Tomi'))::int = 1 then raise notice 'telefonos confiables ok'; else raise notice 'telefonos (bad)'; end if;
end $$;
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
do $$ begin begin perform admin_overview(); raise notice 'outsider (bad)';
  exception when others then raise notice 'outsider bloqueado ok'; end; end $$;
