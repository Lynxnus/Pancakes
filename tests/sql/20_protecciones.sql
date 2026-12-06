-- Protecciones contra borrados (corre como superusuario, igual que el Table Editor). Esperado: 1 y 2 fallan con error; 3, 4 y 5 funcionan.
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false) \g /dev/null
select setup_household('Casa','Mami','#FF9600','1234') \g /dev/null
insert into profiles(name,color) values ('Tomi','#58CC02');
reset role;  -- desde aquí, como el Table Editor (superusuario)
\echo '1) borrar al único admin:'
delete from profiles where name='Mami';
\echo '2) borrar el PIN del admin:'
delete from profile_secret where profile_id=(select id from profiles where name='Mami');
\echo '3) borrar un miembro sin registros (permitido):'
delete from profiles where name='Tomi';
\echo '4) recuperación del caso B: crear otro admin con PIN y luego borrar el primero (permitido):'
with nuevo as (insert into profiles (name,color,role,has_pin,sort_order) values ('Papi','#1CB0F6','admin',true,1) returning id)
insert into profile_secret (profile_id,pin_hash) select id, extensions.crypt('4321', extensions.gen_salt('bf',8)) from nuevo;
delete from profiles where name='Mami';
select name, role, has_pin, (select count(*) from profile_secret s where s.profile_id=p.id) pin_rows, (select count(*) from profile_totals t where t.profile_id=p.id) totals from profiles p;
\echo '5) el PIN nuevo funciona:'
set role authenticated;
select enter_profile((select id from profiles where name='Papi'), '4321') as entrar;
