-- v1.7: el PIN se pide una vez por teléfono. Esperado: "... ok", nunca "(bad)".
\set ON_ERROR_STOP on
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
create or replace function pg_temp.chk(name text, got text, want text) returns void language plpgsql as $$
begin if got is not distinct from want then raise notice '% ok', name; else raise notice '% (bad): %', name, got; end if; end $$;
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select setup_household('Casa','Mami','#FF9600','1234') as code \gset
select create_profile('Tomi', '#58CC02', 'member', 1, '2222') is not null as tomi;
\set tomi '(select id from profiles where name = ''Tomi'')'

-- Teléfono B
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select join_household(:'code') as joined;
select pg_temp.chk('sin pin pide pin', enter_profile(:tomi), 'need_pin');
reset role; select pg_temp.chk('need_pin no cuenta como fallo', (select failed_count::text from profile_secret where profile_id = (select id from profiles where name='Tomi')), '0'); set role authenticated;
select pg_temp.chk('pin malo', enter_profile(:tomi, '9999'), 'wrong_pin');
select pg_temp.chk('pin bueno', enter_profile(:tomi, '2222'), 'ok');
select pg_temp.chk('segunda vez sin pin', enter_profile(:tomi), 'ok');
do $$ begin begin perform 1 from device_trust; raise notice 'trust legible (bad)';
  exception when others then raise notice 'trust ilegible ok'; end; end $$;

-- Teléfono C no hereda la confianza
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select join_household(:'code') as joined_c;
select pg_temp.chk('otro telefono pide pin', enter_profile(:tomi), 'need_pin');
select pg_temp.chk('otro telefono entra con pin', enter_profile(:tomi, '2222'), 'ok');

-- Tomi cambia su PIN desde C: B vuelve a pedirlo, C no
select set_profile_pin(:tomi, '3333');
select pg_temp.chk('C sigue confiable', enter_profile(:tomi), 'ok');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.chk('B pierde confianza', enter_profile(:tomi), 'need_pin');

-- Olvidar en este teléfono
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select forget_profile_here(:tomi);
select pg_temp.chk('olvidado pide pin', enter_profile(:tomi), 'need_pin');

-- Teléfono no vinculado
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin begin perform enter_profile((select id from profiles limit 1)); raise notice 'outsider (bad)';
  exception when others then raise notice 'outsider bloqueado ok'; end; end $$;
