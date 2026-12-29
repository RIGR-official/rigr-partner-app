-- Additive indexes only. No policy, ownership, permission or vendor-data changes.
-- Deploy through the normal migration process during a quiet period.
set lock_timeout = '3s';
set statement_timeout = '60s';
create index if not exists profiles_review_status_role_id_idx on public.profiles (status, role, id);
create index if not exists equipment_owner_created_id_idx on public.equipment (owner_id, created_at desc, id desc);
create index if not exists equipment_status_id_idx on public.equipment (status, id);
create index if not exists equipment_photos_equipment_created_idx on public.equipment_photos (equipment_id, created_at desc, id desc);
create index if not exists equipment_proofs_equipment_created_idx on public.equipment_proofs (equipment_id, created_at desc, id desc);
create index if not exists kyc_documents_owner_kind_idx on public.kyc_documents (owner_id, kind);
create index if not exists notifications_user_created_id_idx on public.notifications (user_id, created_at desc, id desc);
create index if not exists parking_requests_status_id_idx on public.parking_requests (status, id);
create index if not exists technician_requests_status_id_idx on public.technician_requests (status, id);
create index if not exists operator_requests_status_id_idx on public.operator_requests (status, id);
create index if not exists reports_reporter_idx on public.reports (reporter_id);
create index if not exists reports_author_idx on public.reports (author_id);
reset lock_timeout;
reset statement_timeout;
