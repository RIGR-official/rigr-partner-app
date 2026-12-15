-- Let an owner remove a machine photo from Storage after deleting its row.
-- The folder layout is <owner_id>/<equipment_id>/<file>; staff may also remove it.
drop policy if exists "owner files delete" on storage.objects;
create policy "owner files delete" on storage.objects for delete
  using (
    bucket_id = 'machine-photos'
    and (
      is_staff(array['admin'])
      or exists (
        select 1 from public.equipment e
        where e.id::text = (storage.foldername(name))[2]
          and e.owner_id = auth.uid()
      )
    )
  );
