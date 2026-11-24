\echo '=== names: seed, permanence, no duplicates'
\i /home/claude/rigr-app/supabase/seed_nicknames.sql
select count(*) as names_after_seed from alias_pool where alias !~ '^(Alpha|Beta|Free)';
insert into auth.users(id,email) values ('71000000-0000-0000-0000-000000000071','n1@x'),('72000000-0000-0000-0000-000000000072','n2@x');
insert into profiles(id,mobile,role,status) values ('71000000-0000-0000-0000-000000000071','919100000071','owner','draft'),('72000000-0000-0000-0000-000000000072','919100000072','owner','draft');

set role authenticated; select as_user('71000000-0000-0000-0000-000000000071');
select count(*) as offered from offer_aliases();
create temp table pick as select id, alias from alias_pool where held_by='71000000-0000-0000-0000-000000000071' limit 1;
grant all on pick to public;
select choose_alias((select id from pick));
reset role;
select alias, status from alias_pool where id=(select id from pick);

\echo '--- re-running the seed does not free or change the taken name'
\i /home/claude/rigr-app/supabase/seed_nicknames.sql
select status, taken_by is not null as still_owned from alias_pool where id=(select id from pick);

\echo '--- trying to free it, rename it, or delete it (all must fail)'
update alias_pool set status='free', taken_by=null where id=(select id from pick);
update alias_pool set alias='SomethingElse' where id=(select id from pick);
delete from alias_pool where id=(select id from pick);

\echo '--- owner stops using the app: profile and login deleted. Name must stay taken'
delete from profiles where id='71000000-0000-0000-0000-000000000071';
select status as status_after_owner_gone from alias_pool where id=(select id from pick);

\echo '--- the same name in different capitals is rejected'
insert into alias_pool(alias) select upper(alias) from pick;
insert into alias_pool(alias) select lower(alias) from pick;

\echo '--- second owner can never be offered or choose the taken name'
set role authenticated; select as_user('72000000-0000-0000-0000-000000000072');
select count(*) as offered_2 from offer_aliases();
select count(*) as taken_name_among_offers from alias_pool where id=(select id from pick) and held_by='72000000-0000-0000-0000-000000000072';
select choose_alias((select id from pick));
reset role;

\echo '--- 200 owners sign up in a row: every name distinct'
do $$
declare i int; u uuid; picked uuid; begin
  for i in 1..200 loop
    u := gen_random_uuid();
    insert into auth.users(id,email) values (u, 'bulk'||i||'@x');
    insert into profiles(id,mobile,role,status) values (u, '9199'||lpad(i::text,6,'0'), 'owner','draft');
    perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('request.jwt.claims', json_build_object('sub',u,'aal','aal1')::text, true);
    perform * from offer_aliases();
    select id into picked from alias_pool where held_by = u and status='held' limit 1;
    perform choose_alias(picked);
  end loop;
end $$;
select count(*) as taken_total, count(distinct lower(alias)) as distinct_names from alias_pool where status='taken';
