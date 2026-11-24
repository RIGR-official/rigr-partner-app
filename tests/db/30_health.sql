\echo '=== admin_health: owner is refused, admin (aal2) gets numbers'
update storage.objects set metadata = '{"size": 1048576}';
set role authenticated; select as_user('a0000000-0000-0000-0000-00000000000a');
select admin_health();
select as_user('c0000000-0000-0000-0000-00000000000c','aal2');
select admin_health()->>'names_free' as names_free, admin_health()->>'storage_bytes' as storage_bytes;
select as_user('c0000000-0000-0000-0000-00000000000c','aal1');
select admin_health();
reset role;
