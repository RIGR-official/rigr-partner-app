import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { db } from './db.js';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);
const STAFF = ['super_admin', 'admin', 'kyc', 'moderator', 'expert'];

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, session: null, profile: null, alias: null, mfa: null });

  const load = useCallback(async () => {
    let session = await db.auth.getSession();
    if (!session) {
      try { sessionStorage.removeItem('rigr_login_at'); } catch { /* ignore */ }
      setState({ loading: false, session: null, profile: null, alias: null, mfa: null });
      return;
    }
    const [profile] = await db.from('profiles').select({ eq: { id: session.user.id } }).catch(() => []);
    const isStaffRole = !!profile && STAFF.includes(profile.role);
    const maxAgeMs = isStaffRole ? 24 * 3600 * 1000 : 3 * 24 * 3600 * 1000;
    try {
      const loginAt = Number(sessionStorage.getItem('rigr_login_at') || 0);
      if (!loginAt) {
        sessionStorage.setItem('rigr_login_at', String(Date.now()));
      } else if (Date.now() - loginAt > maxAgeMs) {
        sessionStorage.removeItem('rigr_login_at');
        await db.auth.signOut().catch(() => {});
        setState({ loading: false, session: null, profile: null, alias: null, mfa: null });
        return;
      }
    } catch { /* ignore */ }
    let alias = null;
    if (profile?.alias_id) {
      const [a] = await db.from('alias_pool').select({ eq: { id: profile.alias_id } }).catch(() => []);
      alias = a?.alias || null;
    }
    const mfa = profile && STAFF.includes(profile.role) ? await db.auth.mfaState().catch(() => null) : null;
    setState({ loading: false, session, profile: profile || null, alias, mfa });
  }, []);

  useEffect(() => {
    load();
    const off1 = db.authOnChange((_session, event) => {
      if (event === 'PASSWORD_RECOVERY') {
        try { localStorage.setItem('rigr_password_recovery', '1'); } catch { /* ignore */ }
      }
      load();
    });
    const off2 = db.subscribe(['profiles'], () => load());
    return () => { off1(); off2(); };
  }, [load]);

  const value = useMemo(() => {
    const role = state.profile?.role || 'vendor';
    return {
      ...state,
      refresh: load,
      role,
      isStaff: !!state.profile && STAFF.includes(role),
      isAdmin: role === 'admin' || role === 'super_admin',
      isSuperAdmin: role === 'super_admin',
      isVendor: role === 'owner' || role === 'vendor',
    };
  }, [state, load]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// Small hook: load rows now and again whenever the table changes (this is what makes things "appear immediately").
export function useRows(tableName, opts, deps = []) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const reload = useCallback(() => {
    return db.from(tableName).select(opts).then((r) => { setRows(r); setError(null); }).catch((e) => setError(e.message));
  }, [tableName, JSON.stringify(opts)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    reload();
    let timer = null;
    const debouncedReload = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = null; reload(); }, 250 + Math.floor(Math.random() * 400));
    };
    const off = db.subscribe([tableName], debouncedReload);
    return () => { if (timer) clearTimeout(timer); off(); };
  }, [reload, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return { rows, error, reload };
}

// Paginated list for screens that can grow large. It fetches one page at a time
// and replaces the first page after realtime changes instead of refetching the
// entire list on every update.
export function usePagedRows(tableName, opts = {}, pageSize = 25, deps = [], enabled = true) {
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [hasMore, setHasMore] = useState(true);
  const pageRef = useRef(0);
  const loadingRef = useRef(false);
  const key = JSON.stringify(opts);

  const loadPage = useCallback(async (page, replace = false) => {
    if (loadingRef.current || (!replace && !hasMore)) return;
    loadingRef.current = true; setLoading(true); setError(null);
    try {
      const pageRows = await db.from(tableName).select({ ...opts, limit: pageSize, offset: page * pageSize });
      setRows((current) => replace || !current ? pageRows : [...current, ...pageRows]);
      pageRef.current = page;
      setHasMore(pageRows.length === pageSize);
    } catch (err) {
      setError(err);
    } finally {
      loadingRef.current = false; setLoading(false);
    }
  }, [tableName, key, pageSize, hasMore]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!enabled) return undefined;
    pageRef.current = 0; setRows(null); setHasMore(true);
    loadPage(0, true);
    const refresh = () => { pageRef.current = 0; setHasMore(true); loadPage(0, true); };
    const off = db.subscribe([tableName], refresh);
    return off;
  }, [tableName, key, enabled, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMore = useCallback(() => loadPage(pageRef.current + 1), [loadPage]);
  const reload = useCallback(() => {
    pageRef.current = 0;
    setHasMore(true);
    return loadPage(0, true);
  }, [loadPage]);
  return { rows, loadMore, reload, hasMore, loading, error };
}
