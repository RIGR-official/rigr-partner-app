// Log only fixed guidance. Provider text can contain the recipient or OTP.
export function whatsappDiagnostic(code, subcode) {
  switch (code) {
    case 10:
    case 200:
    case 131005:
      return { section: 'sending_permission', check: subcode === 2593181
        ? 'Check app and system user authorization to send for this WhatsApp Business Account. Ask Meta to investigate the trace ID.'
        : 'Check whatsapp_business_messaging and access to the sender account.' };
    case 190:
      return { section: 'access_token', check: 'Check token validity, expiry and issuing app.' };
    case 131042:
      return { section: 'billing_or_eligibility', check: 'Check business eligibility and payment status in WhatsApp Manager.' };
    case 132001:
      return { section: 'template', check: 'Check template name, approval and language on the sender account.' };
    case 132000:
    case 132012:
      return { section: 'template_parameters', check: 'Compare body and button parameters with the approved template.' };
    case 133010:
      return { section: 'registration', check: 'Check Cloud API registration for the sender phone number ID.' };
    case 131026:
      return { section: 'undeliverable', check: 'Check recipient WhatsApp availability. The exact cause may be unavailable.' };
    default:
      return { section: 'unknown', check: 'Review Meta error codes and trace ID if available.' };
  }
}
