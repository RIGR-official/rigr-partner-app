import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
export async function technicianTrackingDatabase(){
 const db=new PGlite(),id=n=>'10000000-0000-0000-0000-'+String(n).padStart(12,'0');
 const owner=id(1),other=id(2),admin=id(3),request=id(10),machine=id(20);
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('test.aal',true))$$;
 create table profiles(id uuid primary key,role text,status text);
 create function is_staff(roles text[]) returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.profiles where id=auth.uid() and(role=any(roles) or role='super_admin')) and auth.jwt()->>'aal'='aal2'$$;
 create table equipment(id uuid primary key,owner_id uuid,status text);
 create table operator_requests(id uuid,owner_id uuid,equipment_id uuid,status text);
 create table parking_requests(id uuid,owner_id uuid,status text);
 create table notifications(id uuid default gen_random_uuid(),user_id uuid,kind text,ref_id uuid,text text);
 create table notification_outbox(notification_id uuid,user_id uuid,kind text,ref_id uuid,text text);
 create table audit_log(id uuid default gen_random_uuid(),actor_id uuid,action text,target text);
 create table technician_requests(id uuid primary key,owner_id uuid references profiles(id),equipment_id uuid references equipment(id),problem_type text,details text,urgency text,city text,preferred_time text,status text default 'requested' check(status in('requested','assigned','visited','closed','declined','cancelled')),technician_name text,created_at timestamptz default now());
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;
 create function storage.foldername(name text) returns text[] language sql immutable as $$select string_to_array(name,'/')$$;
 grant usage on schema public,auth,storage to authenticated;grant select,insert,update,delete on all tables in schema public,storage to authenticated;
 grant execute on all functions in schema public,auth,storage to authenticated;
 alter table technician_requests enable row level security;
 create policy tr_read on technician_requests for select to authenticated using(owner_id=auth.uid() or is_staff(array['admin']));
 create policy tr_insert on technician_requests for insert to authenticated with check(owner_id=auth.uid());`);
 for(const[n,role,status]of [[1,'vendor','approved'],[2,'vendor','approved'],[3,'super_admin','approved'],[4,'kyc','approved'],[5,'moderator','approved'],[6,'vendor','pending']])await db.query('insert into profiles values($1,$2,$3)',[id(n),role,status]);
 await db.query("insert into equipment values($1,$2,'live')",[machine,owner]);
 await db.query("insert into technician_requests(id,owner_id,equipment_id,problem_type) values($1,$2,$3,'Hydraulics')",[request,owner,machine]);
 await db.query("insert into technician_requests(id,owner_id,equipment_id,problem_type,status) values($1,$2,$3,'Other','visited')",[id(11),owner,machine]);
 await db.exec(fs.readFileSync(new URL('../../supabase/migrations/20261229170000_technician_tracking.sql',import.meta.url),'utf8'));

 return {db,id,owner,other,admin,request,machine};
}
