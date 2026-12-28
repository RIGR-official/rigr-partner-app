export const MAX_SESSION_TIMER_DELAY = 2_147_483_647;

export function sessionIdentity(session) {
  if (!session?.user?.id) return null;
  try {
    const part = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(part));
    if (claims.session_id) return `${session.user.id}:${claims.session_id}`;
  } catch { /* Older/demo sessions can use the token as their identity. */ }
  return `${session.user.id}:${session.access_token}`;
}

export function isSessionRejection(error) {
  return error?.status === 401 || ['PT401', 'bad_jwt', 'session_not_found', 'user_not_found', 'refresh_token_not_found', 'refresh_token_already_used'].includes(error?.code);
}

export function isTemporarySessionError(error) {
  return error?.name === 'AbortError' || error?.name === 'TimeoutError' || error?.name === 'AuthRetryableFetchError'
    || error?.status === 0 || error?.status === 429 || error?.status >= 500
    || /failed to fetch|load failed|network|fetch failed|timed? ?out|timeout|offline/i.test(error?.message || '');
}

export async function sessionRequest(request, timeout = 15000) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      request(controller.signal),
      new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new DOMException('Session check timed out. Please retry.', 'TimeoutError')); }, timeout); }),
    ]);
  } finally { clearTimeout(timer); }
}

// Refresh once before a destructive request, never replay the deletion request.
export async function freshActionSession(auth) {
  const { data, error } = await sessionRequest(() => auth.refreshSession());
  if (error) {
    const expired = isSessionRejection(error) || ['refresh_token_expired', 'session_expired'].includes(error.code);
    throw Object.assign(new Error(expired
      ? 'Your session has expired. Sign in again before removing a user.'
      : 'Could not refresh your session. No user was removed. Please retry.'), { status: expired ? 401 : error.status || 503, code: error.code });
  }
  if (!data?.session?.access_token) throw Object.assign(new Error('Your session has expired. Sign in again before removing a user.'), { status: 401 });
  return data.session;
}
