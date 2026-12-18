import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { COMMUNITY_TABLES, getHelpfulMarksTable } from '../shared/communityTables.js';

test('each community uses Helpful votes belonging to its message table', () => {
  assert.equal(getHelpfulMarksTable('messages'), 'helpful_marks');
  for (const { messages } of Object.values(COMMUNITY_TABLES)) {
    assert.equal(getHelpfulMarksTable(messages), messages.replace(/_messages$/, '_helpful_marks'));
  }
});

// Optional embedded Postgres integration test. Supply the installed PGlite
// module path as RIGR_PGLITE_MODULE; no live database or credentials are used.
test('Helpful votes persist, reject duplicates, and count correctly for ordinary vendors', { skip: !process.env.RIGR_PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.RIGR_PGLITE_MODULE).href);
  const db = new PGlite();
  const userA = '10000000-0000-0000-0000-000000000001';
  const userB = '10000000-0000-0000-0000-000000000002';
  const message = '20000000-0000-0000-0000-000000000001';
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table public.profiles (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
      create function public.is_staff(text[]) returns boolean language sql stable as $$ select false $$;
      create function public.is_approved() returns boolean language sql stable as $$ select true $$;
      grant usage on schema public, auth to authenticated;
      insert into public.profiles values ('${userA}'), ('${userB}');
    `);
    for (const { messages } of Object.values(COMMUNITY_TABLES)) {
      await db.exec(`create table public.${messages} (
        id uuid primary key, thread_id uuid, parent_id uuid, author_id uuid,
        body text, edited_at timestamptz, status text default 'ok', solved boolean default false,
        helpful_count integer not null default 0, tagged uuid[] default '{}'
      ); insert into public.${messages}(id, body) values ('${message}', 'A technical answer');
      grant select on public.${messages} to authenticated;`);
    }
    const migration = await readFile(new URL('../supabase/migrations/20261218120000_community_helpful_votes.sql', import.meta.url), 'utf8');
    await db.exec(migration);
    for (const { messages } of Object.values(COMMUNITY_TABLES)) {
      await db.exec(`create trigger msg_update_guard before update on public.${messages}
        for each row execute function public.guard_message_update();`);
      const marks = getHelpfulMarksTable(messages);
      const count = async () => (await db.query(`select helpful_count from public.${messages} where id = '${message}'`)).rows[0].helpful_count;
      await db.exec(`set role authenticated; set request.jwt.claim.sub = '${userA}';
        insert into public.${marks}(message_id,user_id) values ('${message}','${userA}');`);
      assert.equal(await count(), 1);
      await assert.rejects(db.exec(`insert into public.${marks} values ('${message}','${userA}')`));
      assert.equal(await count(), 1);
      await assert.rejects(db.exec(`insert into public.${marks} values ('${message}','${userB}')`));
      await db.exec(`set request.jwt.claim.sub = '${userB}'; insert into public.${marks} values ('${message}','${userB}');`);
      assert.equal(await count(), 2);
      await db.exec(`delete from public.${marks} where user_id = '${userA}';`);
      assert.equal(await count(), 2, 'another vendor cannot remove the first vote');
      await db.exec(`delete from public.${marks} where user_id = '${userB}';`);
      assert.equal(await count(), 1);
      // A fresh read as the first user reproduces the state after page refresh.
      await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${userA}';`);
      assert.equal(await count(), 1);
      assert.equal((await db.query(`select * from public.${marks}`)).rows.length, 1);
      await db.exec('reset role');
    }
  } finally { await db.close(); }
});
