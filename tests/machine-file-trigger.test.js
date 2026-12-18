import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

test('shared machine file trigger handles proof rows without locked and still protects approved photos', { skip: !process.env.RIGR_PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.RIGR_PGLITE_MODULE).href);
  const db = new PGlite();
  const machine = '20000000-0000-0000-0000-000000000001';
  try {
    await db.exec(`create schema auth;
      create function auth.role() returns text language sql as $$ select 'authenticated'::text $$;
      create function is_staff(text[]) returns boolean language sql as $$ select false $$;
      create table equipment(id uuid primary key, owner_id uuid, status text, review_note text);
      create table notifications(user_id uuid, kind text, ref_id uuid, text text);
      create table equipment_photos(id integer primary key, equipment_id uuid, locked boolean default false);
      create table equipment_proofs(id integer primary key, equipment_id uuid, kind text, path text);
      insert into equipment values ('${machine}',null,'draft',null);
      create function machine_files_changed() returns trigger language plpgsql as $$ begin
        if tg_table_name = 'equipment_photos' and tg_op = 'DELETE' and old.locked then return null; end if;
        return null;
      end $$;
      create trigger proofs_changed after insert or update or delete on equipment_proofs for each row execute function machine_files_changed();
      create trigger photos_changed after insert or update or delete on equipment_photos for each row execute function machine_files_changed();`);
    await assert.rejects(db.exec(`insert into equipment_proofs values (1,'${machine}','rc','rc.pdf')`), /has no field "locked"/i);
    const sql = await readFile(new URL('../supabase/migrations/20261218160000_fix_machine_file_trigger_row_types.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    for (const [id, kind] of [[1, 'rc'], [2, 'insurance'], [3, 'invoice']]) {
      await db.query('insert into equipment_proofs values ($1,$2,$3,$4)', [id, machine, kind, `${kind}.pdf`]);
    }
    await db.exec('update equipment_proofs set path = path; delete from equipment_proofs where id=1;');
    assert.equal((await db.query('select * from equipment_proofs')).rows.length, 2);
    await db.exec(`update equipment set status='live'; insert into equipment_proofs values (4,'${machine}','rc_pending','replacement.pdf');`);
    assert.equal((await db.query('select status from equipment')).rows[0].status, 'live');
    await db.exec('delete from equipment_proofs where id=4;');
    assert.equal((await db.query('select status from equipment')).rows[0].status, 'live');
    await db.exec(`insert into equipment_photos values (1,'${machine}',true); update equipment set status='live';`);
    await assert.rejects(db.exec('delete from equipment_photos where id=1'), /Approved machine photos cannot be removed/);
    await db.exec(`insert into equipment_photos values (2,'${machine}',false); delete from equipment_photos where id=2;`);
    assert.equal((await db.query('select * from equipment_photos')).rows.length, 1);
  } finally { await db.close(); }
});
