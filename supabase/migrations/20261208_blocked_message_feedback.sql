-- Save blocked-message feedback without returning a Staff-only report row.
alter table public.reports add column if not exists message_body text;
alter table public.reports add column if not exists author_id uuid;

create or replace function public.submit_blocked_message_feedback(p_text text)
returns void language plpgsql security definer set search_path = public as $$
declare
  caller uuid := auth.uid();
  feedback text := trim(coalesce(p_text, ''));
begin
  if caller is null or not coalesce(is_approved(), false) then
    raise exception 'Sign in with an approved account to send feedback.';
  end if;
  if char_length(feedback) not between 1 and 526 then
    raise exception 'Feedback must be between 1 and 526 characters.';
  end if;
  insert into public.reports (reporter_id, author_id, reason, message_body)
  values (caller, caller, 'blocked_word_feedback', feedback);
end $$;
revoke all on function public.submit_blocked_message_feedback(text) from public;
grant execute on function public.submit_blocked_message_feedback(text) to authenticated;
