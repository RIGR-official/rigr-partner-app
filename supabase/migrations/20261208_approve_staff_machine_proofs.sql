-- Promote existing queued proofs on machines registered by staff.
-- Keep earlier document versions and leave AI-rejected proofs under review.
begin;

-- The files have not changed. Avoid sending a live machine back to review
-- when only its existing proof records are being reclassified.
alter table public.equipment_proofs disable trigger proofs_changed;

update public.equipment_proofs as proof
set kind = left(proof.kind, -8)
from public.equipment as machine
where machine.id = proof.equipment_id
  and machine.added_by_admin
  and proof.kind in ('rc_pending', 'insurance_pending', 'invoice_pending')
  and proof.ai_decision is distinct from 'REJECT';

alter table public.equipment_proofs enable trigger proofs_changed;

commit;
