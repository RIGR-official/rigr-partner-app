begin;
-- Draft uploads do not enter review until an explicit, atomic submission.
-- Existing files retain their prior behaviour/state; no existing file is removed.
alter table public.equipment_photos add column if not exists is_draft boolean not null default false;
alter table public.equipment_proofs add column if not exists is_draft boolean not null default false;

create or replace function public.guard_machine_file_draft() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'service_role' or is_staff(array['admin']) then return case when tg_op = 'DELETE' then old else new end; end if;
  if current_setting('rigr.submitting_machine', true) = 'yes' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'UPDATE' then
    if new.is_draft is distinct from old.is_draft or new.equipment_id is distinct from old.equipment_id then
      raise exception 'Use Send for review to submit draft files';
    end if;
    if not old.is_draft then raise exception 'Submitted files cannot be changed. Upload a replacement.'; end if;
  end if;
  if tg_op = 'DELETE' then
    if tg_table_name = 'equipment_photos' then
      if old.locked then raise exception 'Approved machine photos cannot be removed'; end if;
    elsif not old.is_draft and old.kind not like '%_pending'
      and exists(select 1 from equipment where id=old.equipment_id and status in ('live','pending')) then
      raise exception 'Keep the existing ownership proof until its replacement is approved';
    end if;
    return old;
  end if;
  return new;
end $$;
drop trigger if exists machine_photo_draft_guard on public.equipment_photos;
create trigger machine_photo_draft_guard before update or delete on public.equipment_photos for each row execute function public.guard_machine_file_draft();
drop trigger if exists machine_proof_draft_guard on public.equipment_proofs;
create trigger machine_proof_draft_guard before update or delete on public.equipment_proofs for each row execute function public.guard_machine_file_draft();

-- File changes cannot alter machine status or notify reviewers. Submission is explicit.
create or replace function public.machine_files_changed() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  -- Status is changed only by submission, never by upload/removal.
  return null;
end $$;
drop trigger if exists photos_changed on public.equipment_photos;
create trigger photos_changed after insert or update or delete on public.equipment_photos for each row execute function public.machine_files_changed();
drop trigger if exists proofs_changed on public.equipment_proofs;
create trigger proofs_changed after insert or update or delete on public.equipment_proofs for each row execute function public.machine_files_changed();

create or replace function public.equipment_ready(eid uuid) returns boolean
language sql stable set search_path=public as $$
  select (select count(*) from equipment_photos where equipment_id=eid and not is_draft)>=3
    and exists(select 1 from equipment where id=eid and monthly_rate>0)
    and (exists(select 1 from equipment_proofs where equipment_id=eid and not is_draft and kind in ('rc','rc_pending'))
      or (exists(select 1 from equipment_proofs where equipment_id=eid and not is_draft and kind in ('insurance','insurance_pending'))
      and exists(select 1 from equipment_proofs where equipment_id=eid and not is_draft and kind in ('invoice','invoice_pending'))));
$$;

create or replace function public.lock_approved_machine_photos() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if new.status='live' and old.status is distinct from new.status then
    update equipment_photos set locked=true where equipment_id=new.id and not is_draft;
  end if;
  return new;
end $$;

create or replace function public.submit_machine_draft(machine_id uuid, approve boolean default false)
returns public.equipment language plpgsql security definer set search_path=public as $$
declare m public.equipment; result public.equipment; replacement record;
begin
  select * into m from equipment where id=machine_id for update;
  if not found or auth.uid() is null or not (m.owner_id=auth.uid() or is_staff(array['admin'])) then
    raise exception 'You cannot submit this machine';
  end if;
  if approve and not (is_staff(array['admin']) and m.added_by_admin) then
    raise exception 'Only RIGR can approve its assigned machines';
  end if;
  if m.status in ('pending','live') and not exists(select 1 from equipment_photos where equipment_id=machine_id and is_draft)
     and not exists(select 1 from equipment_proofs where equipment_id=machine_id and is_draft) then
    return m; -- Retry after an interrupted response must not submit twice.
  end if;
  perform set_config('rigr.submitting_machine','yes',true);
  update equipment_photos set is_draft=false where equipment_id=machine_id and is_draft;
  -- A failed cleanup or ambiguous upload response can leave two saved drafts.
  -- Submit only the newest choice for each document kind; never remove originals.
  delete from equipment_proofs where id in (
    select id from (select id,row_number() over(partition by kind order by created_at desc,id desc) position
      from equipment_proofs where equipment_id=machine_id and is_draft) choices where position>1
  );
  update equipment_proofs set is_draft=false where equipment_id=machine_id and is_draft;
  if not equipment_ready(machine_id) then raise exception 'Add at least 3 photos, a rental rate and ownership proof before sending for review'; end if;
  if approve then
    -- Explicit staff approval also handles revisions to an already-live machine.
    for replacement in select distinct on (kind) id,kind from equipment_proofs
      where equipment_id=machine_id and not is_draft and kind like '%_pending'
      order by kind,created_at desc,id desc loop
      delete from equipment_proofs where equipment_id=machine_id
        and kind in (replace(replacement.kind,'_pending',''),replacement.kind)
        and id<>replacement.id and not is_draft;
      update equipment_proofs set kind=replace(kind,'_pending','') where id=replacement.id;
    end loop;
    update equipment_photos set locked=true where equipment_id=machine_id and not is_draft;
  end if;
  update equipment set status=case when approve then 'live' else 'pending' end,
    review_note=case when approve then null else 'Machine files submitted for RIGR review.' end
    where id=machine_id returning * into result;
  perform set_config('rigr.submitting_machine','',true);
  return result;
end $$;
revoke all on function public.submit_machine_draft(uuid,boolean) from public;
grant execute on function public.submit_machine_draft(uuid,boolean) to authenticated;
notify pgrst, 'reload schema';

commit;
