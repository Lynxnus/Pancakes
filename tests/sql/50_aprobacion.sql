-- v1.6: aprobación de registros con el PIN de otra persona. Esperado: "... ok", nunca "(bad)".
\set ON_ERROR_STOP on
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select setup_household('Casa','Mami','#FF9600','1234') as code \gset
select create_profile('Tomi', '#58CC02', 'member', 1, '2222') is not null as tomi;
select create_profile('Lola', '#1CB0F6', 'member', 1, null) is not null as lola_sin_pin;
\set basura '(select id from tasks where name = ''Sacar la basura'')'

-- 1. Desactivada: register_log funciona como siempre
select points > 0 as sin_aprobacion_ok from register_log(:basura);

-- 2. Un miembro no puede activarla; el admin sí
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select join_household(:'code') as joined;
select enter_profile((select id from profiles where name='Tomi'), '2222') as tomi_entra;
update household set approval_required = true;
do $$ begin if (select approval_required from household) then raise notice 'miembro activa (bad)'; else raise notice 'miembro no activa ok'; end if; end $$;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
update household set approval_required = true;

-- 3. Activada: register_log se niega
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
do $$ begin begin perform register_log((select id from tasks where name = 'Sacar la basura')); raise notice 'sin aprobar (bad)';
  exception when others then raise notice 'sin aprobar bloqueado ok'; end; end $$;

-- 4. El PIN propio no aprueba; el de otra persona sí y queda registrado quién aprobó
select register_approved(:basura, '{}', null, '2222')->>'status' as propio_wrong_pin;
select register_approved(:basura, '{}', null, '1234')->>'status' as otro_ok;
do $$ begin
  if (select p.name from logs l join profiles p on p.id = l.approved_by where l.profile_id = me() order by l.created_at desc limit 1) = 'Mami'
  then raise notice 'aprobado por Mami ok'; else raise notice 'aprobado por (bad)'; end if;
end $$;

-- 5. No se puede falsificar el contador desde la API, y 5 fallos bloquean
do $$ begin begin update devices set approval_failed = 0; raise notice 'reinicia contador (bad)';
  exception when others then raise notice 'reinicia contador bloqueado ok'; end; end $$;
select register_approved(:basura, '{}', null, '0000')->>'status' as f1;
select register_approved(:basura, '{}', null, '0000')->>'status' as f2;
select register_approved(:basura, '{}', null, '0000')->>'status' as f3;
select register_approved(:basura, '{}', null, '0000')->>'status' as f4;
select register_approved(:basura, '{}', null, '0000')->>'status' as f5;
select register_approved(:basura, '{}', null, '1234')->>'status' as bloqueado_locked;

-- 6. insert_log_core no es accesible por la API
do $$ begin begin perform insert_log_core((select id from tasks limit 1), '{}', null, null); raise notice 'core directo (bad)';
  exception when others then raise notice 'core directo bloqueado ok'; end; end $$;

-- 7. Teléfono no vinculado no registra
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
do $$ begin begin perform register_approved((select id from tasks limit 1), '{}', null, '1234'); raise notice 'outsider (bad)';
  exception when others then raise notice 'outsider bloqueado ok'; end; end $$;
