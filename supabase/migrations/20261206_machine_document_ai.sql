alter table public.equipment_proofs add column if not exists ai_decision text check (ai_decision in ('ACCEPT','REJECT'));
alter table public.equipment_proofs add column if not exists ai_reason text;
alter table public.equipment_proofs add column if not exists backend_verification_required boolean not null default false;
alter table public.equipment_proofs add column if not exists ai_checked_at timestamptz;
