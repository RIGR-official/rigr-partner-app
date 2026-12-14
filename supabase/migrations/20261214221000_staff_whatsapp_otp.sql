-- Allow the server-side WhatsApp OTP verifier to serve staff accounts too.
-- Role authorization is handled by /api/auth/verify-otp. Keep this function
-- server-only: verifying an OTP alone must not expose it to browser clients.
revoke execute on function public.rigr_verify_whatsapp_code(text, text)
  from public, anon, authenticated;

grant execute on function public.rigr_verify_whatsapp_code(text, text)
  to service_role;

comment on function public.rigr_verify_whatsapp_code(text, text) is
  'Server-only WhatsApp OTP verifier; supports registered owner, vendor, admin, and super_admin mobiles.';

notify pgrst, 'reload schema';
