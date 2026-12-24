import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('benefit cancellation preserves ownership and eligibility while distinguishing cancelled from closed', async () => {
  const db = new PGlite();
  const owner = '10000000-0000-0000-0000-000000000001';
  const other = '10000000-0000-0000-0000-000000000002';
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;`);
    for (const table of ['operator_requests','technician_requests','parking_requests']) {
      const statuses = table === 'operator_requests' ? "'requested','matching','provided','closed','declined'" : table === 'technician_requests' ? "'requested','assigned','visited','closed','declined'" : "'requested','approved','declined','cancelled'";
      await db.exec(`create table ${table}(id uuid primary key,owner_id uuid,status text check(status in (${statuses})),created_at timestamptz default now());`);
    }
    await db.exec(await readFile(new URL('../supabase/migrations/20261224130000_benefit_cancellation_status.sql',import.meta.url),'utf8'));
    const cancel = async(kind,id) => (await db.query('select public.cancel_benefit_request($1,$2) as result',[kind,id])).rows[0].result;
    await db.query("select set_config('test.uid',$1,false)",[owner]);
    let sequence = 10;
    for (const [kind,table,eligible,blocked] of [
      ['operator','operator_requests',['requested','matching'],['provided','closed']],
      ['technician','technician_requests',['requested','assigned'],['visited','closed']],
      ['parking','parking_requests',['requested'],['approved','declined']],
    ]) {
      for (const status of [...eligible,...blocked]) {
        const id = '20000000-0000-0000-0000-'+String(sequence++).padStart(12,'0');
        await db.query(`insert into ${table}(id,owner_id,status) values($1,$2,$3)`,[id,owner,status]);
        await db.query("select set_config('test.uid',$1,false)",[other]);
        assert.equal(await cancel(kind,id),false,'another owner cannot cancel');
        await db.query("select set_config('test.uid','',false)");
        assert.equal(await cancel(kind,id),false,'no authenticated owner cannot cancel');
        await db.query("select set_config('test.uid',$1,false)",[owner]);
        const allowed = eligible.includes(status);
        assert.equal(await cancel(kind,id),allowed,kind+' '+status);
        assert.equal((await db.query(`select status from ${table} where id=$1`,[id])).rows[0].status,allowed?'cancelled':status);
        if(allowed)assert.equal(await cancel(kind,id),true,'repeated cancellation is idempotent');
      }
    }
    assert.equal(await cancel('unknown','20000000-0000-0000-0000-000000000999'),false);
    assert.equal((await db.query("select count(*)::int as count from pg_indexes where indexname like '%_owner_history_idx'")).rows[0].count,3);
  } finally { await db.close(); }
});
