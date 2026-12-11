alter table public.moderation_events add column if not exists details jsonb;

create index if not exists moderation_events_recent_blocks_idx
  on public.moderation_events (author_id, created_at desc) where verdict = 'block';

notify pgrst, 'reload schema';
