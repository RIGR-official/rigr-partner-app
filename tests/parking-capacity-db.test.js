import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { PARKING_ERRORS } from '../shared/parkingCapacity.js';

const id = n => '10000000-0000-0000-0000-' + String(n).padStart(12, '0');
const base = Math.floor(Date.now() / 86400000) * 86400000 + 30 * 86400000;
const date = offset => new Date(base + offset * 86400000).toISOString().slice(0, 10);
const migration = await readFile(new URL('../supabase/migrations/20270102160000_parking_capacity.sql', import.meta.url), 'utf8');

test('parking database capacity guards', async t => {
  const db = new PGlite();
  const insert = (n, from, to = from, status = 'approved', location = id(1)) => db.query('insert into parking_requests(id,location_id,from_date,to_date,status) values($1,$2,$3,$4,$5)', [id(n), location, date(from), date(to), status]);
  const reset = async (slots = 2) => {
    await db.exec('truncate parking_requests, parking_locations;');
    await db.query('insert into parking_locations(id,slots,max_days,active) values ($1,$3,30,true),($2,1,30,true)', [id(1), id(2), slots]);
  };
  try {
    await db.exec(`create role anon; create role authenticated;
      create table parking_locations(id uuid primary key, slots int not null, max_days int not null, active boolean not null);
      create table parking_requests(id uuid primary key, location_id uuid, from_date date, to_date date, status text, admin_note text);`);
    await reset(1);
    await insert(10, 0); await insert(11, 0);
    await db.exec(migration);
    await db.exec(migration);
    await t.test('migration is rerunnable, preserves legacy rows and does not block unrelated dates', async () => {
      assert.equal((await db.query('select count(*)::int as n from parking_requests')).rows[0].n, 2);
      await insert(12, 1);
      await assert.rejects(insert(13, 0), { code: 'PT409', message: PARKING_ERRORS.full });
    });
    await t.test('inclusive endpoints reject a shared boundary; next-day stays are independent', async () => {
      await reset(1); await insert(10, 0, 2);
      await assert.rejects(insert(11, 2, 3), { code: 'PT409' });
      await insert(12, 3, 4);
    });
    await t.test('counts peak per date rather than every overlapping record', async () => {
      await reset(); await insert(10, 0); await insert(11, 1); await insert(12, 2);
      await insert(13, 0, 2);
      assert.equal((await db.query('select public.parking_peak_occupancy($1,$2,$3) as n', [id(1), date(0), date(2)])).rows[0].n, 2);
      await assert.rejects(insert(14, 1), { code: 'PT409' });
    });
    await t.test('pending, declined, cancelled and other-yard rows do not consume the slot', async () => {
      await reset(1);
      for (const [i, status] of ['requested', 'declined', 'cancelled'].entries()) await insert(10 + i, 0, 2, status);
      await insert(15, 0, 2, 'approved', id(2)); await insert(16, 0, 2);
      await assert.rejects(db.query("update parking_requests set status='approved' where id=$1", [id(10)]), { code: 'PT409' });
      assert.equal((await db.query('select status from parking_requests where id=$1', [id(10)])).rows[0].status, 'requested');
      await db.query("update parking_requests set status='cancelled' where id=$1", [id(16)]);
      await db.query("update parking_requests set status='approved' where id=$1", [id(10)]);
    });
    await t.test('approved edits exclude themselves and fail atomically when moved into a full yard/date', async () => {
      await reset(1); await insert(10, 0); await insert(11, 2); await insert(12, 0, 3, 'approved', id(2));
      await db.query('update parking_requests set to_date=$1 where id=$2', [date(1), id(10)]);
      await assert.rejects(db.query('update parking_requests set to_date=$1 where id=$2', [date(2), id(10)]), { code: 'PT409' });
      await assert.rejects(db.query('update parking_requests set location_id=$1 where id=$2', [id(2), id(10)]), { code: 'PT409' });
      const saved = (await db.query('select location_id,to_date::text from parking_requests where id=$1', [id(10)])).rows[0];
      assert.deepEqual(saved, { location_id: id(1), to_date: date(1) });
    });
    await t.test('multi-row approvals roll back together', async () => {
      await reset(1); await insert(10, 0, 2, 'requested'); await insert(11, 0, 2, 'requested');
      await assert.rejects(db.exec("update parking_requests set status='approved'"), { code: 'PT409' });
      assert.equal((await db.query("select count(*)::int as n from parking_requests where status='approved'")).rows[0].n, 0);
    });
    await t.test('approval validates finite dates, yard assignment, open status and max stay', async () => {
      await reset();
      await assert.rejects(insert(10, 2, 1), { code: '22023', message: PARKING_ERRORS.dates });
      await assert.rejects(insert(11, 0, 0, 'approved', null), { code: 'PT400', message: PARKING_ERRORS.yard });
      await assert.rejects(insert(12, 0, 0, 'approved', id(99)), { code: 'PT400' });
      await assert.rejects(insert(13, 0, 30), { code: '22023', message: PARKING_ERRORS.stay });
      await assert.rejects(db.query("insert into parking_requests values($1,$2,$3,'infinity','approved',null)", [id(14), id(1), date(0)]), { code: '22023' });
      await db.query('update parking_locations set active=false where id=$1', [id(1)]);
      await assert.rejects(insert(15, 0), { code: 'PT409', message: PARKING_ERRORS.closed });
      await insert(16, 0, 0, 'requested', null);
      await db.query("update parking_requests set status='declined' where id=$1", [id(16)]);
    });
    await t.test('slot reductions protect current/future stays, allow closing and ignore historical stays', async () => {
      await reset(); await insert(10, 0); await insert(11, 0);
      await assert.rejects(db.query('update parking_locations set slots=1 where id=$1', [id(1)]), { code: 'PT409', message: PARKING_ERRORS.reduction });
      await db.query('update parking_locations set active=false where id=$1', [id(1)]);
      await db.exec("delete from parking_requests; update parking_locations set active=true; insert into parking_requests values ('10000000-0000-0000-0000-000000000010','10000000-0000-0000-0000-000000000001',current_date-2,current_date-1,'approved',null)");
      await db.query('update parking_locations set slots=0 where id=$1', [id(1)]);
      await assert.rejects(db.query('update parking_locations set slots=-1 where id=$1', [id(1)]), { code: '22023' });
    });
    await t.test('occupancy helper is internal and approved-capacity index is present', async () => {
      assert.equal((await db.query("select has_function_privilege('authenticated','public.parking_peak_occupancy(uuid,date,date,uuid)','execute') as allowed")).rows[0].allowed, false);
      assert.equal((await db.query("select count(*)::int as n from pg_indexes where indexname='parking_requests_approved_capacity_idx'")).rows[0].n, 1);
    });
  } finally { await db.close(); }
});
