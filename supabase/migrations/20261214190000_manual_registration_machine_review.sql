-- Registration and machine documents are reviewed by Admin/Super Admin only.
-- OpenAI is reserved for community moderation and translation.
drop function if exists public.finish_vendor_ai_review(uuid, uuid, boolean, text);

notify pgrst, 'reload schema';
