import { fail, json, sbAdmin } from '../_lib.js';

const CLIENTS = new Set(['browser', 'installed']);

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  const client = req.headers.get('x-rigr-client');
  if (!CLIENTS.has(client)) return fail(400, 'Unknown client type.');
  try {
    const authorization = req.headers.get('authorization') || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    if (!token) return fail(401, 'Please log in.');
    const { data, error: authError } = await sbAdmin().auth.getUser(token);
    if (authError || !data?.user) return fail(401, 'Please log in.');
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    const sessionId = claims?.session_id;
    if (typeof sessionId !== 'string') return fail(401, 'Invalid session.');
    const { error } = await sbAdmin().from('rigr_session_policies').upsert({
      session_id: sessionId,
      user_id: data.user.id,
      client_type: client,
    }, { onConflict: 'session_id' });
    if (error) return fail(503, 'Session policy storage is not ready.');
    return json({ ok: true, client });
  } catch (error) {
    return fail(error.status || 500, error.status ? error.message : 'Could not register the session.');
  }
}
