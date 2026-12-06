-- Pruebas de acceso y RLS. Esperado: cada bloque DO imprime "... ok" (nunca "(bad)"); loza_points_unchanged = 8; tomi_role = member; outsider_* = 0.
\set ON_ERROR_STOP on
-- helper to act as a device
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select setup_status() as status_before;
select setup_household('Casa Wayne','Mami','#FF9600','1234') as code \gset
select setup_status() as status_admin;
select count(*) tasks from tasks;
-- second device
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select setup_status() as status_d2;
select count(*) as tasks_visible_before_join from tasks;
select join_household('WRONGCODE') as bad_join;
select join_household(:'code') as good_join;
select count(*) as tasks_visible_after from tasks;
-- admin creates member without pin
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into profiles(name,color,role,points_multiplier,sort_order) values ('Tomi','#58CC02','member',1.5,1);
select set_profile_pin((select id from profiles where name='Tomi'), null);
select featured_task_id from household;
update household set featured_task_id=(select id from tasks where name='Barrer el piso'), featured_on=house_today(), featured_multiplier=2;
-- device 2 enters as Tomi (no pin) and as Mami with wrong pin
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select enter_profile((select id from profiles where name='Mami'),'0000') as mami_wrong;
select is_admin() as d2_admin;
select enter_profile((select id from profiles where name='Tomi')) as tomi_enter;
-- member cannot edit tasks
update tasks set points=999 where name='Lavar la loza';
select points as loza_points_unchanged from tasks where name='Lavar la loza';
-- register barrer (featured x2 * 1.5 = 18)
select points, multiplier, featured, zone_id is not null as has_zone, answers from register_log(
 (select id from tasks where name='Barrer el piso'),
 jsonb_build_object((select f.id::text from task_fields f join tasks t on t.id=f.task_id where t.name='Barrer el piso' and kind='zone'), (select id::text from zones where name='Living'), 'junk','x'),
 'listo');
-- direct insert blocked
do $$ begin begin insert into logs(profile_id,task_name,task_icon,base_points,points,logged_on) values (me(),'x','x',1,1000,current_date); raise notice 'DIRECT INSERT ALLOWED (bad)'; exception when insufficient_privilege then raise notice 'direct insert blocked ok'; end; end $$;
-- has_pin cannot be faked via update (member can't update profiles anyway)
update profiles set role='admin' where name='Tomi';
select role as tomi_role from profiles where name='Tomi';
-- reaction to own log blocked
do $$ begin begin insert into reactions(log_id,profile_id,kind) values ((select id from logs limit 1), me(),'heart'); raise notice 'self reaction allowed (bad)'; exception when others then raise notice 'self reaction blocked ok: %', sqlerrm; end; end $$;
-- admin reacts
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into reactions(log_id,profile_id,kind) values ((select id from logs limit 1), me(),'heart');
select count(*) reactions from reactions;
select * from leaderboard(house_today()-6, house_today());
select * from profile_points();
select * from streaks();
-- redemption without enough points
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
do $$ begin begin perform redeem_reward((select id from rewards order by cost limit 1)); raise notice 'redeemed?'; exception when others then raise notice 'redeem blocked ok: %', sqlerrm; end; end $$;
-- undo own log
delete from logs where profile_id = me();
select count(*) as logs_after_undo from logs;
-- admin cannot demote last admin
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ begin begin update profiles set role='member' where name='Mami'; raise notice 'demoted (bad)'; exception when others then raise notice 'last admin guarded ok: %', sqlerrm; end; end $$;
-- unknown device sees nothing, cannot register
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select count(*) as outsider_profiles from profiles;
select count(*) as outsider_logs from logs;
do $$ begin begin perform register_log((select id from tasks limit 1)); raise notice 'outsider registered (bad)'; exception when others then raise notice 'outsider blocked ok: %', sqlerrm; end; end $$;
select setup_status() as outsider_status;
-- anon role sees nothing
reset role; set role anon;
do $$ begin begin perform count(*) from profiles; raise notice 'anon read (bad)'; exception when insufficient_privilege then raise notice 'anon blocked ok'; end; end $$;
reset role;
-- secret not readable
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ begin begin perform count(*) from profile_secret; raise notice 'secret read (bad)'; exception when insufficient_privilege then raise notice 'secret blocked ok'; end; end $$;
