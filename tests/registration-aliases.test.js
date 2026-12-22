import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

test('registration username offers are exclusive, expire safely and confirm idempotently', { skip: !process.env.RIGR_PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.RIGR_PGLITE_MODULE).href);
  const db = new PGlite();
  const first = '10000000-0000-0000-0000-000000000001';
  const second = '10000000-0000-0000-0000-000000000002';
  try {
    await db.exec(`create schema auth; create role anon; create role authenticated;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create table profiles(id uuid primary key, status text, alias_id uuid);
      create table alias_pool(id uuid primary key, alias text unique, status text, held_by uuid, held_until timestamptz, offered_at timestamptz, taken_by uuid);
      insert into profiles values ('${first}','draft',null),('${second}','draft',null);
      insert into alias_pool(id,alias,status) select ('20000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, 'AvailableName' || n, 'free' from generate_series(1,12) n;`);
    await db.exec(await readFile(new URL('../supabase/migrations/20261219100000_registration_available_aliases.sql', import.meta.url), 'utf8'));
    const actAs = id => db.query("select set_config('test.uid', $1, false)", [id]);
    await assert.rejects(db.query('select * from offer_aliases()'), /Sign in/);
    await actAs(first);
    const offers = (await db.query('select * from offer_aliases()')).rows;
    assert.equal(offers.length, 5);
    const again = (await db.query('select * from offer_aliases()')).rows;
    assert.deepEqual(again.map(r => r.id), offers.map(r => r.id));
    await actAs(second);
    const others = (await db.query('select * from offer_aliases()')).rows;
    assert.ok(others.every(r => !offers.some(a => a.id === r.id)));
    await assert.rejects(db.query('select claim_alias_by_name($1)', [offers[0].alias]), /no longer available/);
    await db.exec(await readFile(new URL('../supabase/migrations/20261222121000_confirm_registration_alias_offer.sql', import.meta.url), 'utf8'));
    const confirm = async id => (await db.query('select confirm_registration_alias($1) as name', [id])).rows[0].name;
    await assert.rejects(confirm(offers[0].id), { code: 'PT409' });
    await actAs(first);
    await db.query('update alias_pool set held_until=now()-interval \'1 second\' where id=$1', [offers[0].id]);
    await assert.rejects(confirm(offers[0].id), { code: 'PT409' });
    const chosen = offers[1];
    assert.equal(await confirm(chosen.id), chosen.alias);
    assert.equal(await confirm(chosen.id), chosen.alias);
    await db.query('select claim_alias_by_name($1)', [chosen.alias.toUpperCase()]);
    await assert.rejects(confirm(offers[2].id), /cannot be changed/);
    assert.equal((await db.query('select alias_id from profiles where id=$1', [first])).rows[0].alias_id, chosen.id);
    assert.deepEqual((await db.query('select alias from offer_aliases()')).rows.map(r => r.alias), [chosen.alias]);
    assert.equal((await db.query("select count(*)::int as n from alias_pool where held_by=$1 and status='held'", [first])).rows[0].n, 0);
  } finally { await db.close(); }
});
