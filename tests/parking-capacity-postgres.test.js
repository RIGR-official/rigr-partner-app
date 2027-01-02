import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';

const connection = process.env.RIGR_PARKING_PG_URL;

test('real PostgreSQL serializes parking approvals and slot reductions', {
  skip: connection ? false : 'Set RIGR_PARKING_PG_URL to a disposable local rigr_parking_test database.',
  timeout: 45000,
}, async t => {
  const url = new URL(connection);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Only a loopback test database is permitted.');
  assert.equal(url.pathname, '/rigr_parking_test', 'Refusing to modify any other database.');
  const env = { ...process.env, PGHOST: url.hostname.replace(/^\[|\]$/g, ''), PGPORT: url.port || '5432', PGDATABASE: 'rigr_parking_test', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGCONNECT_TIMEOUT: '5' };
  const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'];
  const sql = value => {
    const result = spawnSync('psql', args, { input: value, env, encoding: 'utf8', windowsHide: true, timeout: 10000 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error(result.stderr || 'psql failed');
    return result.stdout.trim();
  };
  assert.equal(sql("select count(*) from pg_tables where schemaname='public' and tablename in ('parking_requests','parking_locations')"), '0', 'Existing parking tables must not be overwritten.');
  assert.equal(sql("select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('parking_peak_occupancy','enforce_parking_capacity','enforce_parking_slot_reduction')"), '0', 'Existing functions must not be overwritten.');
  let created = false;
  const sessions = new Set();
  const session = name => {
    const child = spawn('psql', args, { env: { ...env, PGAPPNAME: name }, windowsHide: true });
    const state = { child, stdout: '', stderr: '', done: false };
    child.stdout.on('data', data => { state.stdout += data; });
    child.stderr.on('data', data => { state.stderr += data; });
    state.closed = new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', code => { state.done = true; sessions.delete(state); resolve(code); });
    });
    sessions.add(state);
    return state;
  };
  const until = async condition => {
    const deadline = Date.now() + 6000;
    while (!condition()) {
      if (Date.now() > deadline) throw Error('Timed out waiting for the parking database barrier.');
      await pause(35);
    }
  };
  const marker = (state, name) => until(() => {
    if (state.done) throw Error(state.stderr || 'psql exited before ' + name);
    return state.stdout.includes(name);
  });
  const yard = '10000000-0000-0000-0000-000000000001';
  const first = '10000000-0000-0000-0000-000000000010';
  const second = '10000000-0000-0000-0000-000000000011';
  const approve = id => `update parking_requests set status='approved' where id='${id}';`;
  try {
    sql(`do $$ begin if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if; if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if; end $$;
      create table parking_locations(id uuid primary key, slots int not null, max_days int not null, active boolean not null);
      create table parking_requests(id uuid primary key, location_id uuid, from_date date, to_date date, status text);`);
    created = true;
    sql(await readFile(new URL('../supabase/migrations/20270102160000_parking_capacity.sql', import.meta.url), 'utf8'));
    for (const scenario of [
      { name: 'two read-committed approvals for the last slot', first: approve(first), next: approve(second), error: /PT409/, slots: '1', approved: '1' },
      { name: 'repeatable-read stale occupancy must retry', first: approve(first), next: approve(second), repeatable: true, error: /40001/, slots: '1', approved: '1' },
      { name: 'slot reduction waits for an approval and then fails', first: approve(first), next: 'update parking_locations set slots=0;', error: /PT409/, slots: '1', approved: '1' },
      { name: 'approval waits for a reduction and then rejects the closed capacity', first: 'update parking_locations set slots=0;', next: approve(second), error: /PT409/, slots: '0', approved: '0' },
      { name: 'a rolled-back approval releases capacity for the waiting approval', first: approve(first), next: approve(second), rollback: true, slots: '1', approved: '1' },
    ]) {
      await t.test(scenario.name, async () => {
        sql(`truncate parking_requests,parking_locations; insert into parking_locations values('${yard}',1,7,true);
          insert into parking_requests values('${first}','${yard}',current_date+1,current_date+2,'requested'),('${second}','${yard}',current_date+1,current_date+2,'requested');`);
        const contender = session('rigr_parking_contender');
        contender.child.stdin.write(`begin isolation level ${scenario.repeatable ? 'repeatable read' : 'read committed'}; select count(*) from parking_requests;\n\\echo PRIMED\n`);
        await marker(contender, 'PRIMED');
        const holder = session('rigr_parking_holder');
        holder.child.stdin.write(`begin; ${scenario.first}\n\\echo HELD\n`);
        await marker(holder, 'HELD');
        contender.child.stdin.end(`${scenario.next} commit;\n`);
        await until(() => sql("select count(*) from pg_stat_activity where application_name='rigr_parking_contender' and wait_event_type='Lock'") === '1');
        holder.child.stdin.end(`${scenario.rollback ? 'rollback' : 'commit'};\n`);
        assert.equal(await holder.closed, 0, holder.stderr);
        assert.equal(await contender.closed, scenario.error ? 3 : 0, contender.stderr);
        if (scenario.error) assert.match(contender.stderr, scenario.error);
        assert.equal(sql("select count(*) from parking_requests where status='approved'"), scenario.approved);
        assert.equal(sql('select slots from parking_locations'), scenario.slots);
      });
    }
  } finally {
    for (const state of sessions) state.child.kill();
    await Promise.allSettled([...sessions].map(state => state.closed));
    if (created) sql(`drop table parking_requests; drop table parking_locations;
      drop function public.enforce_parking_capacity(); drop function public.enforce_parking_slot_reduction();
      drop function public.parking_peak_occupancy(uuid,date,date,uuid);`);
  }
});
