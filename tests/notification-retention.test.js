import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('seven-day migration replaces the old job, is repeatable, and deletes only expired read/unread notifications', async () => {
  const db = new PGlite();
  try {
    // pg_cron is unavailable in embedded Postgres; stub only its scheduling API.
    // The migration and the scheduled DELETE itself execute as real PostgreSQL.
    await db.exec(`
      create table public.notifications (id text primary key, created_at timestamptz not null, read boolean not null);
      create schema cron;
      create table cron.job(jobid serial primary key, jobname text, schedule text, command text);
      create function cron.unschedule(integer) returns boolean language sql as 'delete from cron.job where jobid=$1 returning true';
      create function cron.schedule(text,text,text) returns integer language sql as 'insert into cron.job(jobname,schedule,command) values ($1,$2,$3) returning jobid';
      insert into cron.job(jobname,schedule,command) values ('rigr-delete-expired-notifications','* * * * *','old 48-hour cleanup'),('unrelated-job','0 0 * * *','untouched');
    `);
    const source = fs.readFileSync(new URL('../supabase/migrations/20261229160000_notification_retention_seven_days.sql', import.meta.url), 'utf8');
    const migration = source.replace('create extension if not exists pg_cron;', '');
    await db.exec(migration); await db.exec(migration);
    const { rows } = await db.query("select * from cron.job where jobname='rigr-delete-expired-notifications'");
    assert.equal(rows.length, 1); assert.equal(rows[0].schedule, '* * * * *');
    assert.equal((await db.query("select command from cron.job where jobname='unrelated-job'")).rows[0].command, 'untouched');
    await db.exec(`insert into public.notifications values
      ('recent',now(),false),('three-days-read',now()-interval '3 days',true),
      ('three-days-unread',now()-interval '3 days',false),('just-under-seven',now()-interval '6 days 23 hours 59 minutes',false),
      ('expired-read',now()-interval '7 days 1 minute',true),('expired-unread',now()-interval '8 days',false);`);
    await db.exec(rows[0].command);
    assert.deepEqual((await db.query('select id from public.notifications order by id')).rows.map(row=>row.id), ['just-under-seven','recent','three-days-read','three-days-unread']);
  } finally { await db.close(); }
});
