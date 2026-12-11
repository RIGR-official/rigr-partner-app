import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from './db.js';
import { STAFF_ROLES } from './staffRoles.js';
import { AuthContext } from './authContext.js';

export { useAuth } from './authContext.js';

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, session: null, profile: null, alias: null, mfa: null });
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const id = ++loadId.current;
    const session = await db.auth.getSession().catch(() => null);
    if (id !== loadId.current) return;
    if (!session) {
      setState({ loading: false, session: null, profile: null, alias: null, mfa: null });
      return;
    }
    let deadline = null;
    if (db.mode !== 'demo') {
      try {
        deadline = await db.auth.sessionDeadline();
      } catch (error) {
        if (id === loadId.current) {
          const sessionError = error.code === 'PGRST202'
            ? 'Session verification is unavailable until the session deadline migration is applied in Supabase.'
            : 'Could not verify your session. Please try again.';
          setState({ loading: false, session: null, profile: null, alias: null, mfa: null, sessionError });
        }
        return;
      }
      if (id !== loadId.current) return;
      if (!(Date.parse(deadline) > Date.now())) {
        setState({ loading: false, session: null, profile: null, alias: null, mfa: null });
        await db.auth.expireSession().catch(() => {});
        return;
      }
    }
    const [profile] = await db.from('profiles').select({ eq: { id: session.user.id } }).catch(() => []);
    const isStaffRole = !!profile && STAFF_ROLES.includes(profile.role);
    let alias = null;
    if (profile?.alias_id) {
      const [a] = await db.from('alias_pool').select({ eq: { id: profile.alias_id } }).catch(() => []);
      alias = a?.alias || null;
    }
    const mfa = isStaffRole ? await db.auth.mfaState().catch(() => null) : null;
    if (id === loadId.current) setState({ loading: false, session, profile: profile || null, alias, mfa, deadline });
  }, []);

  useEffect(() => {
    load();
    const off1 = db.authOnChange(() => { load(); });
    const off2 = db.subscribe(['profiles'], () => load());
    const onResume = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('pageshow', onResume);
    return () => {
      loadId.current++;
      off1();
      off2();
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('pageshow', onResume);
    };
  }, [load]);

  useEffect(() => {
    if (!state.deadline) return undefined;
    const timer = setTimeout(load, Math.max(0, Date.parse(state.deadline) - Date.now()));
    return () => clearTimeout(timer);
  }, [load, state.deadline]);

  const value = useMemo(() => {
    const role = state.profile?.role || 'vendor';
    return {
      ...state,
      refresh: load,
      role,
      isStaff: !!state.profile && STAFF_ROLES.includes(role),
      isAdmin: role === 'admin' || role === 'super_admin',
      isSuperAdmin: role === 'super_admin',
      isVendor: role === 'owner' || role === 'vendor',
    };
  }, [state, load]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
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
