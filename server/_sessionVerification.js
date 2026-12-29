// Separate rejected user credentials from a failed Auth service or server API key.
export function rejectedUserToken(error) {
  if (!error) return false;
  const message = String(error.message || '');
  if (error.code === 'invalid_api_key' || /api.?key|secret key|publishable key/i.test(message)) return false;
  if (['bad_jwt', 'jwt_expired', 'session_expired', 'session_not_found', 'user_not_found', 'no_authorization'].includes(error.code)) return true;
  if (error.status === 401 || error.status === 403) return true;
  return error.status === 400 && /jwt.*(?:expired|invalid|malformed)|invalid jwt|token.*(?:expired|invalid|malformed)|invalid.*(?:token|signature)/i.test(message);
}

export function sessionFailureDiagnostic(error, token, key) {
  let message = String(error?.message || '');
  for (const secret of [token, key]) if (secret) message = message.replaceAll(secret, '[redacted]');
  message = message.replace(/sb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, '[redacted]').replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted]');
  return { status: error?.status, code: error?.code, message: message.slice(0, 240) };
}
