// REAL data layer, used when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set.
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, FN } from './config.js';

// Owners stay signed in. Staff (admin panel) keep their session only for the browser session,
// unless they tick "Trust this device", which keeps it for 30 days on that device.
const TRUST_KEY = 'rigr_trusted_until';
const STAFF_KEY = 'rigr_staff';
export const trustedNow = () => { try { return Number(localStorage.getItem(TRUST_KEY) || 0) > Date.now(); } catch { return false; } };
const staffMode = () => { try { return localStorage.getItem(STAFF_KEY) === '1'; } catch { return false; } };
const useLocal = () => !staffMode() || trustedNow();
const trustedStorage = {
  getItem: (k) => (useLocal() ? localStorage.getItem(k) : sessionStorage.getItem(k)),
  setItem: (k, v) => (useLocal() ? localStorage.setItem(k, v) : sessionStorage.setItem(k, v)),
  removeItem: (k) => { localStorage.removeItem(k); sessionStorage.removeItem(k); },
};

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storage: typeof window !== 'undefined' ? trustedStorage : undefined },
});

const unwrap = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

function table(name) {
  const filt = (q, { eq, neq } = {}) => {
    Object.entries(eq || {}).forEach(([k, v]) => { q = Array.isArray(v) ? q.in(k, v) : q.eq(k, v); });
    Object.entries(neq || {}).forEach(([k, v]) => { q = q.neq(k, v); });
    return q;
  };
  return {
    async select(opts = {}) {
      let q = filt(sb.from(name).select('*'), opts);
      if (opts.order) q = q.order(opts.order[0], { ascending: opts.order[1] ?? true });
      if (opts.limit) q = q.limit(opts.limit);
      let rows = unwrap(await q);
      if (opts.filter) rows = rows.filter(opts.filter);
      return rows;
    },
    async insert(row) { return unwrap(await sb.from(name).insert(row).select()); },
    async update(patch, opts = {}) { return unwrap(await filt(sb.from(name).update(patch), opts).select()); },
    async delete(opts = {}) { return unwrap(await filt(sb.from(name).delete(), opts).select()); },
  };
}

async function authHeader() {
  const { data } = await sb.auth.getSession();
  return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
}

async function callFn(name, body) {
  const res = await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) }, body: JSON.stringify(body || {}) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok && !json.verdict) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

export const supa = {
  mode: 'supabase',
  auth: {
    async getSession() { const { data } = await sb.auth.getSession(); return data.session; },
    onChange(cb) { const { data } = sb.auth.onAuthStateChange((_e, s) => cb(s)); return () => data.subscription.unsubscribe(); },
    async sendOtp(mobile) { return callFn('send-otp', { mobile }); },
    async verifyOtp(mobile, code) {
      try { localStorage.removeItem(STAFF_KEY); localStorage.removeItem(TRUST_KEY); } catch { /* ignore */ }
      const r = await callFn('verify-otp', { mobile, code });
      const { data, error } = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'magiclink' });
      if (error) throw new Error(error.message);
      return data.session;
    },
    async staffLogin(email, password) {
      try { localStorage.setItem(STAFF_KEY, '1'); } catch { /* ignore */ }
      return unwrap(await sb.auth.signInWithPassword({ email, password })).session;
    },
    // Moves the signed-in session to long-term storage for 30 days on this device.
    async trustDevice(days = 30) {
      try {
        localStorage.setItem(TRUST_KEY, String(Date.now() + days * 86400000));
        for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); if (k && k.startsWith('sb-')) localStorage.setItem(k, sessionStorage.getItem(k)); }
      } catch { /* ignore */ }
      return true;
    },
    async mfaState() {
      const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      const { data: f } = await sb.auth.mfa.listFactors();
      return { enrolled: (f?.totp || []).some((x) => x.status === 'verified'), aal2: aal?.currentLevel === 'aal2', factors: f?.totp || [] };
    },
    async mfaEnroll() { return unwrap(await sb.auth.mfa.enroll({ factorType: 'totp' })); },
    async mfaVerify(code, factorId) {
      const st = await this.mfaState();
      const id = factorId || st.factors.find((x) => x.status === 'verified')?.id || st.factors[0]?.id;
      const ch = unwrap(await sb.auth.mfa.challenge({ factorId: id }));
      unwrap(await sb.auth.mfa.verify({ factorId: id, challengeId: ch.id, code }));
      return true;
    },
    async signOut() { try { localStorage.removeItem(TRUST_KEY); localStorage.removeItem(STAFF_KEY); } catch { /* ignore */ } await sb.auth.signOut(); },
    async signOutEverywhere() { try { localStorage.removeItem(TRUST_KEY); localStorage.removeItem(STAFF_KEY); } catch { /* ignore */ } await sb.auth.signOut({ scope: 'global' }); },
  },
  from: table,
  async rpc(name, args) { return unwrap(await sb.rpc(name, args)); },
  async upload(bucket, path, blob) { unwrap(await sb.storage.from(bucket).upload(path, blob, { upsert: true, contentType: blob.type })); return path; },
  async url(bucket, path) { const r = await sb.storage.from(bucket).createSignedUrl(path, 300); return r.data?.signedUrl || ''; },
  subscribe(tables, cb) {
    const ch = sb.channel(`rt-${tables.join('-')}-${Math.random().toString(16).slice(2)}`);
    tables.forEach((t) => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => cb(t)));
    ch.subscribe();
    return () => { sb.removeChannel(ch); };
  },
  callFn,
};
