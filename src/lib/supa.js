import { createReadCoordinator } from './readCoordinator.js';
// REAL data layer, used when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set.
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, FN } from './config.js';
import { adminPasswordRecovery } from './adminPasswordRecovery.js';
import { isStandalone } from './install.js';

import { createSessionStorage } from './sessionStorage.js';
import { sessionRequest, freshActionSession } from './sessionRecovery.js';

export const trustedNow = () => false;
const installedClient = isStandalone();
const legacyStorageKey = 'sb-' + new URL(SUPABASE_URL).hostname.split('.')[0] + '-auth-token';
const storageKey = legacyStorageKey + (installedClient ? '-installed' : '-browser');
const authStorage = typeof window !== 'undefined' ? createSessionStorage({ installed: installedClient, storageKey, legacyStorageKey }) : undefined;
const readCoordinator = createReadCoordinator();
export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey,
    storage: authStorage },
});

sb.auth.onAuthStateChange(() => { readCoordinator.clear(); });

function clearLocalLogin() {
  readCoordinator.clear();
  let token = null;
  try { token = JSON.parse(authStorage?.getItem(storageKey) || 'null')?.access_token; } catch { /* Local cleanup still works if storage is unavailable. */ }
  authStorage?.removeItem(storageKey);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('rigr:local-signout', { detail: storageKey }));
  return token;
}

function revokeLogin(token, scope) {
  if (token) void sessionRequest(() => sb.auth.admin.signOut(token, scope)).catch(() => {});
}

const unwrap = ({ data, error, status }) => { if (error) throw Object.assign(new Error(error.message), { code: error.code, status: error.status ?? status }); return data; };

function table(name) {
  const filt = (q, { eq, neq } = {}) => {
    Object.entries(eq || {}).forEach(([k, v]) => { q = Array.isArray(v) ? q.in(k, v) : q.eq(k, v); });
    Object.entries(neq || {}).forEach(([k, v]) => { q = q.neq(k, v); });
    return q;
  };
  return {
    async select(opts = {}) {
      return readCoordinator.run(name, 'select', opts, async () => {
      let q = filt(sb.from(name).select(opts.columns || '*'), opts);
      if (opts.order) q = q.order(opts.order[0], { ascending: opts.order[1] ?? true });
      if (opts.keyset) {
        const [column, ascending] = opts.order;
        const operator = ascending ? 'gt' : 'lt';
        q = q.order('id', { ascending: !!ascending });
        if (opts.cursor) {
          const { value, id } = opts.cursor;
          q = q.or(`${column}.${operator}.${value},and(${column}.eq.${value},id.${operator}.${id})`);
        }
      }
      if (opts.limit) q = q.limit(opts.limit);
      if (Number.isInteger(opts.offset) && opts.offset >= 0) q = q.range(opts.offset, opts.offset + (opts.limit || 1000) - 1);
      let rows = unwrap(await q);
      if (opts.filter) rows = rows.filter(opts.filter);
      return rows;
      });
    },
    async count(opts = {}) {
      if (opts.filter) return (await table(name).select(opts)).length;
      return readCoordinator.run(name, 'count', opts, async () => {
        const {count,error} = await filt(sb.from(name).select('*', {head:true,count:'exact'}),opts);
        if (error) throw error;
        return count ?? 0;
      });
    },
    async insert(row, opts = {}) { readCoordinator.invalidate(name); try { return unwrap(await sb.from(name).insert(row).select(opts.returning || '*')); } finally { readCoordinator.invalidate(name); } },
    async update(patch, opts = {}) { readCoordinator.invalidate(name); try { return unwrap(await filt(sb.from(name).update(patch), opts).select(opts.returning || '*')); } finally { readCoordinator.invalidate(name); } },
    async delete(opts = {}) { readCoordinator.invalidate(name); try { return unwrap(await filt(sb.from(name).delete(), opts).select(opts.returning || '*')); } finally { readCoordinator.invalidate(name); } },
  };
}

async function authHeader(fresh = false) {
  if (fresh) {
    const session = await freshActionSession(sb.auth);
    return { Authorization: `Bearer ${session.access_token}` };
  }
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
}

async function callFn(name, body) {
  const isPublicRead = name === 'teaser';
  const res = await fetch(`${FN}/${name}`, isPublicRead
    ? { method: 'GET', credentials: 'include' }
    : { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', ...(await authHeader(name === 'remove-user')) }, body: JSON.stringify(body || {}) });
  const raw = await res.text();
  let json = null;
  try { json = raw ? JSON.parse(raw) : null; } catch { /* A missing API route may return an HTML page. */ }
  if (['create-admin', 'create-vendor'].includes(name) && !json && (res.ok || res.status === 404)) {
    const hint = import.meta.env.DEV ? ' Run vercel dev to serve API routes locally.' : ` Check the Vercel deployment logs for ${name}.`;
    throw new Error(`The account creation server function is unavailable.${hint}`);
  }
  if (res.status === 404 && !json) {
    const hint = import.meta.env.DEV
      ? ' Restart `npm run dev` to load the local Node.js API handler.'
      : ' Confirm this deployment includes api/[...route].js and server/routes/post.js, then redeploy the latest commit.';
    throw new Error(`The ${name} API route could not be reached.${hint}`);
  }
  if (!json && res.ok) throw new Error(`The ${name} API route returned an unexpected response. Check the Vercel route and deployment logs.`);
  if (!res.ok && !json?.verdict) {
    const message = json?.error || (res.status >= 500
      ? `The ${name} server function failed (${res.status}). Check the Vercel Function logs for this request.`
      : `Request failed (${res.status})`);
    throw Object.assign(new Error(message), { status: res.status, code: json?.code, documentKind: json?.document_kind, attemptsLeft: json?.attempts_left, retryAfter: json?.retry_after || Number(res.headers.get('retry-after')) || undefined });
  }
  if (res.ok && !['teaser','doc-url','document-verification-mode'].includes(name)) readCoordinator.clear();
  return json;
}

async function registerSessionClient() {
  const res = await sessionRequest(async signal => fetch(`${FN}/session-policy`, {
    signal, method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(await authHeader()), 'X-Rigr-Client': installedClient ? 'installed' : 'browser' },
  }));
  const raw = await res.text();
  let json;
  try { json = raw ? JSON.parse(raw) : null; } catch { throw Object.assign(new Error('Session verification is temporarily unavailable.'), { status: res.status >= 500 ? res.status : 503 }); }
  if (!res.ok) throw Object.assign(new Error(json?.error || 'Could not verify your session.'), { code: json?.code, status: res.status });
  return json;
}

const urlCache = new Map();
const rtListeners = new Map(); // table -> Set<cb>
let rtChannels = new Map(); // table -> RealtimeChannel (one shared channel per table app-wide)

function ensureChannel(tableName) {
  if (rtChannels.has(tableName)) return;
  const ch = sb.channel(`rt-shared-${tableName}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: tableName }, () => {
      readCoordinator.invalidate(tableName);
      rtListeners.get(tableName)?.forEach((fn) => fn(tableName));
    })
    .subscribe();
  rtChannels.set(tableName, ch);
}

export const supa = {
  mode: 'supabase',
  auth: {
    async getSession() { const { data, error } = await sb.auth.getSession(); if (error) throw error; return data.session; },
    async registerSessionClient() { return registerSessionClient(); },
    async sessionDeadline() {
      const { data, error, status } = await sessionRequest(signal => sb.rpc('rigr_current_session_deadline').abortSignal(signal));
      if (error?.code === 'PT401') return null;
      if (error) throw Object.assign(error, { status: error.status ?? status });
      return data;
    },
    async expireSession() {
      const token = clearLocalLogin();
      revokeLogin(token, 'local');
      void import('./push.js').then(module => module.disablePhonePush()).catch(() => {});
      await sb.auth.signOut({ scope: 'local' });
    },
    onChange(cb) {
      const { data } = sb.auth.onAuthStateChange((event, s) => cb(s, event));
      const onLocalLogout = event => { if (event.detail === storageKey) cb(null, 'SIGNED_OUT'); };
      const onStorage = event => { if (event.key === (installedClient ? 'rigr-installed:' : 'rigr-browser:') + storageKey + ':migrated' && event.newValue === 'out') cb(null, 'SIGNED_OUT'); };
      window.addEventListener('rigr:local-signout', onLocalLogout);
      window.addEventListener('storage', onStorage);
      return () => { data.subscription.unsubscribe(); window.removeEventListener('rigr:local-signout', onLocalLogout); window.removeEventListener('storage', onStorage); };
    },
    async sendOtp(mobile) { return callFn('send-otp', { mobile }); },
    async verifyOtp(mobile, code, { join = false } = {}) {
      try { localStorage.removeItem(STAFF_KEY); localStorage.removeItem(TRUST_KEY); } catch { /* ignore */ }
      const r = await callFn('verify-otp', { mobile, code: String(code || '').toUpperCase(), join });
      const { data, error } = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'magiclink' });
      if (error) throw new Error(error.message);
      return data.session;
    },
    async staffLogin(email, password) {
      // Check the role before publishing a session to the app.
      const verify = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { storageKey: 'rigr-staff-verification', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      try {
        const tokens = await callFn('password-login', { email, password });
        const { session, user } = unwrap(await verify.auth.setSession(tokens));
        const profile = unwrap(await verify.from('profiles').select('role,status').eq('id', user.id).maybeSingle());
        if (!['admin', 'super_admin'].includes(profile?.role) || profile.status !== 'approved') {
          throw new Error('Staff login is only for approved Admin and Super Admin accounts. Vendors can sign in on the vendor login page.');
        }
        return unwrap(await sb.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token })).session;
      } catch (error) {
        await verify.auth.signOut({ scope: 'local' }).catch(() => {});
        throw error;
      }
    },
    async vendorLogin(email, password) {
      try { localStorage.removeItem(STAFF_KEY); localStorage.removeItem(TRUST_KEY); } catch { /* ignore */ }
      const { data, error } = await sb.auth.signInWithPassword({
        email: email.trim().toLowerCase(), password,
      });
      if (error) throw new Error(error.message);
      const profile = unwrap(await sb.from('profiles').select('role').eq('id', data.user.id).maybeSingle());
      if (!['owner', 'vendor'].includes(profile?.role)) {
        await sb.auth.signOut({ scope: 'local' }).catch(() => {});
        throw new Error('Use the staff login page for this account.');
      }
      return data.session;
    },
    async vendorSignUp(email, password, registration) {
      const normalizedEmail = email.trim().toLowerCase();
      try { localStorage.removeItem(STAFF_KEY); localStorage.removeItem(TRUST_KEY); } catch { /* ignore */ }
      let createError = null;
      try { await callFn('register-vendor', { email: normalizedEmail, password, registration }); }
      catch (error) { createError = error; }
      try {
        const tokens = await callFn('password-login', { email: normalizedEmail, password });
        const signedIn = unwrap(await sb.auth.setSession(tokens));
        if (!createError) return signedIn;
        const [existing] = await table('profiles').select({ eq: { id: signedIn.user.id } });
        const isIncompleteVendor = existing && ['draft', 'rejected'].includes(existing.status) && ['owner', 'vendor'].includes(existing.role);
        if (isIncompleteVendor) return signedIn; // recover a user that the server created before its request timed out
        await sb.auth.signOut();
      } catch { /* return the original registration failure below */ }
      if (createError) throw createError;
      throw new Error('The account was created but could not be signed in. Please try logging in.');
    },
    async setVendorCredentials(email, password) {
      const { data, error } = await sb.auth.updateUser(
        { email: email.trim().toLowerCase(), password, data: { rigr_vendor_email_login: true } },
        { emailRedirectTo: `${window.location.origin}/login` },
      );
      if (error) throw new Error(error.message);
      return data.user;
    },
    createVendorPasswordRecovery() {
      const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'rigr-vendor-password-recovery' },
      });
      let verified = false;
      return {
        async sendCode(email) {
          unwrap(await client.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` }));
        },
        async verifyCode(email, token) {
          verified = false;
          const { user, session } = unwrap(await client.auth.verifyOtp({ email, token, type: 'recovery' }));
          if (!user || !session) throw new Error('Request a new email code.');
          const profile = unwrap(await client.from('profiles').select('role').eq('id', user.id).maybeSingle());
          if (!['owner', 'vendor'].includes(profile?.role)) throw new Error('Use the recovery screen for your account type.');
          verified = true;
        },
        async updatePassword(password) {
          if (!verified) throw new Error('Verify your email code first.');
          unwrap(await client.auth.updateUser({ password }));
          verified = false;
        },
        async close() {
          try { await client.auth.signOut({ scope: 'local' }); }
          finally { await client.auth.dispose(); }
        },
      };
    },
    async updateVendorPassword(password) {
      return unwrap(await sb.auth.updateUser({ password }));
    },
    createPasswordRecovery() {
      // A recovery code creates a session. Keep it out of the app's sign-in storage.
      const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'rigr-admin-password-recovery',
        },
      });
      return adminPasswordRecovery(client);
    },
    // Staff still complete MFA after a fresh sign-in.
    async trustDevice() {
      return false;
    },
    async mfaState() {
      const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      const { data: f } = await sb.auth.mfa.listFactors();
      return { enrolled: (f?.totp || []).some((x) => x.status === 'verified'), aal2: aal?.currentLevel === 'aal2', factors: f?.totp || [] };
    },
    async mfaEnroll() { return unwrap(await sb.auth.mfa.enroll({ factorType: 'totp' })); },
    async mfaUnenroll(factorId) { return unwrap(await sb.auth.mfa.unenroll({ factorId })); },
    async mfaVerify(code, factorId) {
      const st = await this.mfaState();
      const id = factorId || st.factors.find((x) => x.status === 'verified')?.id || st.factors[0]?.id;
      const ch = unwrap(await sb.auth.mfa.challenge({ factorId: id }));
      unwrap(await sb.auth.mfa.verify({ factorId: id, challengeId: ch.id, code }));
      return true;
    },
    async signOut() { const token = clearLocalLogin(); revokeLogin(token, 'global'); void import('./push.js').then(module => module.disablePhonePush()).catch(() => {}); try { localStorage.removeItem(TRUST_KEY); localStorage.removeItem(STAFF_KEY); } catch { /* ignore */ } await sb.auth.signOut({ scope: 'local' }); },
    async signOutEverywhere() { await (await import('./push.js')).disablePhonePush().catch(() => {}); try { localStorage.removeItem(TRUST_KEY); localStorage.removeItem(STAFF_KEY); } catch { /* ignore */ } await sb.auth.signOut({ scope: 'global' }); },
  },
  from: table,
  async rpc(name, args) {
    readCoordinator.clear();
    try {
      const { data, error } = await sb.rpc(name, args);
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
      return data;
    } finally { readCoordinator.clear(); }
  },
  async upload(bucket, path, blob, { upsert = true, minimumBytes = 10240, contentType } = {}) {
    if (!blob || blob.size < minimumBytes) throw new Error(minimumBytes === 1 ? 'Choose a non-empty file.' : 'File must be at least 10 KB.');
    if (blob.size > 5 * 1048576) throw new Error('File must be under 5 MB.');
    unwrap(await sb.storage.from(bucket).upload(path, blob, { upsert, contentType: contentType || blob.type }));
    return path;
  },
  async removeFiles(bucket, paths) {
    const list = Array.isArray(paths) ? paths : [paths];
    if (!list.length) return [];
    return unwrap(await sb.storage.from(bucket).remove(list));
  },
  async url(bucket, path) {
    const key = `${bucket}/${path}`;
    const hit = urlCache.get(key);
    if (hit && hit.exp > Date.now()) return hit.url;
    const r = await sb.storage.from(bucket).createSignedUrl(path, 300);
    const signed = r.data?.signedUrl || '';
    if (signed) {
      if (urlCache.size > 500) urlCache.clear();
      urlCache.set(key, { url: signed, exp: Date.now() + 240000 });
    }
    return signed;
  },
  subscribe(tables, cb, scope) {
    if (scope) {
      const [table] = tables;
      const { column, value } = scope;
      let subscribed = false;
      const channel = sb.channel(`rows-${table}-${column}-${value}-${crypto.randomUUID()}`);
      const filter = `${column}=eq.${value}`;
      for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
        // Postgres Changes does not support filters on delete events.
        channel.on('postgres_changes', { schema: 'public', table, event, ...(event === 'DELETE' ? {} : { filter }) },
          (payload) => { readCoordinator.invalidate(table); cb(table, payload); });
      }
      channel.subscribe((status) => {
        if (status !== 'SUBSCRIBED') return;
        if (subscribed || scope.reconcileOnJoin) cb(table, null);
        subscribed = true;
      });
      return () => { void sb.removeChannel(channel); };
    }
    tables.forEach((t) => {
      if (!rtListeners.has(t)) rtListeners.set(t, new Set());
      rtListeners.get(t).add(cb);
      ensureChannel(t);
    });
    return () => {
      tables.forEach((t) => {
        const set = rtListeners.get(t);
        if (!set) return;
        set.delete(cb);
        if (set.size === 0) {
          rtListeners.delete(t);
          const ch = rtChannels.get(t);
          if (ch) { sb.removeChannel(ch); rtChannels.delete(t); }
        }
      });
    };
  },
  callFn,
};
