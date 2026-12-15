// One door to the data. Screens import `db` and never care whether it is demo mode or the real backend.
import { DEMO } from './config.js';

let impl = null;
let loading = null;

export function getDb() {
  if (impl) return Promise.resolve(impl);
  if (!loading) {
    loading = (DEMO ? import('./demo.js').then((m) => m.demo) : import('./supa.js').then((m) => m.supa)).then((m) => { impl = m; return m; });
  }
  return loading;
}

// Convenience proxy: db.from('x').select() etc. work after the first await.
export const db = {
  get mode() { return DEMO ? 'demo' : 'supabase'; },
  auth: new Proxy({}, { get: (_t, k) => async (...a) => (await getDb()).auth[k](...a) }),
  from: (name) => new Proxy({}, { get: (_t, k) => async (...a) => (await getDb()).from(name)[k](...a) }),
  rpc: async (...a) => (await getDb()).rpc(...a),
  upload: async (...a) => (await getDb()).upload(...a),
  removeFiles: async (...a) => (await getDb()).removeFiles(...a),
  url: async (...a) => (await getDb()).url(...a),
  callFn: async (...a) => (await getDb()).callFn(...a),
  subscribe(tables, cb, scope) {
    let off = () => {};
    let cancelled = false;
    getDb().then((d) => { if (!cancelled) off = d.subscribe(tables, cb, scope); });
    return () => { cancelled = true; off(); };
  },
  authOnChange(cb) {
    let off = () => {};
    let cancelled = false;
    getDb().then((d) => { if (!cancelled) off = d.auth.onChange(cb); });
    return () => { cancelled = true; off(); };
  },
};
