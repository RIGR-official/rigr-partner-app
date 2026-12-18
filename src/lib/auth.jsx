import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from './db.js';
import { STAFF_ROLES } from './staffRoles.js';
import { AuthContext } from './authContext.js';
import { getLang, loadInterfaceTranslations, setLang } from './i18n.js';

export { useAuth } from './authContext.js';

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, session: null, profile: null, alias: null, mfa: null });
  const loadId = useRef(0);
  const verifiedDeadline = useRef(null);

  const load = useCallback(async (recheck = true) => {
    const id = ++loadId.current;
    const session = await db.auth.getSession().catch(() => null);
    if (id !== loadId.current) return;
    if (!session) {
      verifiedDeadline.current = null;
      setState({ loading: false, session: null, profile: null, alias: null, mfa: null });
      return;
    }
    let deadline = null;
    if (db.mode !== 'demo') {
      try {
        await db.auth.registerSessionClient();
        const token = session.access_token;
        if (!recheck && token && verifiedDeadline.current?.token === token && Date.parse(verifiedDeadline.current.deadline) > Date.now()) {
          deadline = verifiedDeadline.current.deadline;
        } else {
          deadline = await db.auth.sessionDeadline();
          if (id === loadId.current) verifiedDeadline.current = { token, deadline };
        }
      } catch (error) {
        if (id === loadId.current) {
          const sessionError = error.code === 'PGRST202'
            ? 'Session verification is unavailable until the session deadline migration is applied in Supabase.'
            : error.message || 'Could not verify your session. Please try again.';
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
    let profile;
    try {
      [profile] = await db.from('profiles').select({ eq: { id: session.user.id } });
    } catch {
      if (id === loadId.current) setState({ loading: false, session, profile: null, alias: null, mfa: null, sessionError: 'Could not load your profile. Please retry.' });
      return;
    }
    if (!profile) {
      if (id === loadId.current) setState({ loading: false, session, profile: null, alias: null, mfa: null, sessionError: 'Your profile could not be found. Retry the session check or contact RIGR support.' });
      return;
    }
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
    let scheduled;
    const schedule = () => {
      clearTimeout(scheduled);
      scheduled = setTimeout(() => load(false), 25);
    };
    schedule();
    const off1 = db.authOnChange(schedule);
    const onResume = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('pageshow', onResume);
    return () => {
      loadId.current++;
      clearTimeout(scheduled);
      off1();
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('pageshow', onResume);
    };
  }, [load]);

  const sessionUserId = state.session?.user?.id;
  useEffect(() => {
    if (!sessionUserId) return undefined;
    return db.subscribe(['profiles'], (_table, change) => {
      if (!change || (change.new?.id ?? change.old?.id) === sessionUserId) void load(false);
    }, { column: 'id', value: sessionUserId });
  }, [load, sessionUserId]);

  useEffect(() => {
    if (!state.deadline) return undefined;
    const timer = setTimeout(load, Math.max(0, Date.parse(state.deadline) - Date.now()));
    return () => clearTimeout(timer);
  }, [load, state.deadline]);

  const profileLanguage = state.profile?.lang;
  useEffect(() => {
    if (['en', 'hi'].includes(profileLanguage) && profileLanguage !== getLang()) setLang(profileLanguage);
    if (profileLanguage === 'hi') void loadInterfaceTranslations();
  }, [state.profile?.id, profileLanguage]);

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
export function useRows(tableName, opts, deps = [], enabled = true, scopeColumn) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const reload = useCallback(() => {
    return db.from(tableName).select(opts).then((r) => { setRows(r); setError(null); }).catch((e) => setError(e.message));
  }, [tableName, JSON.stringify(opts)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!enabled) return undefined;
    reload();
    let timer = null;
    const debouncedReload = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = null; reload(); }, 250 + Math.floor(Math.random() * 400));
    };
    const scope = scopeColumn ? { column: scopeColumn, value: opts.eq[scopeColumn] } : undefined;
    const off = db.subscribe([tableName], (_table, change) => {
      if (!scope || !change) return debouncedReload();
      const id = change.new?.id ?? change.old?.id;
      if (id !== scope.value) return;
      if (change.eventType === 'DELETE') setRows([]);
      else if (Object.entries(opts.eq).every(([column, value]) => change.new?.[column] === value)) setRows([change.new]);
    }, scope);
    return () => { if (timer) clearTimeout(timer); off(); };
  }, [reload, enabled, scopeColumn, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return { rows, error, reload };
}

// Scoped subscriptions merge individual changes and reconcile on reconnect.
// Unscoped lists refresh the first page when a table changes.
export function usePagedRows(tableName, opts = {}, pageSize = 25, deps = [], enabled = true, scopeColumn, nextPageSize = pageSize) {
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [hasMore, setHasMore] = useState(true);
  const pageRef = useRef(0);
  const cursorRef = useRef(null);
  const loadingRef = useRef(null);
  const changesDuringFetch = useRef([]);
  const pendingRefresh = useRef(false);
  const loadedCountRef = useRef(0);
  const key = JSON.stringify(opts);
  const activeList = useRef(null);
  // A completed send belongs to the same thread even if the sort changed.
  const listKey = JSON.stringify([tableName, opts.eq]);
  activeList.current = listKey;

  const loadPage = useCallback(async (page, replace = false) => {
    if (loadingRef.current || (!replace && !hasMore)) return;
    const request = Symbol();
    changesDuringFetch.current = [];
    loadingRef.current = request; setLoading(true); setError(null);
    try {
      // A subscription reconnect should keep the pages the reader has loaded.
      const refreshSize = scopeColumn ? Math.max(pageSize, loadedCountRef.current) : pageSize;
      const requestSize = replace ? refreshSize : nextPageSize;
      const pagination = scopeColumn && db.mode !== 'demo'
        ? { keyset: true, cursor: replace ? null : cursorRef.current }
        : { offset: replace ? 0 : loadedCountRef.current };
      const pageRows = await db.from(tableName).select({ ...opts, ...pagination, limit: requestSize });
      if (loadingRef.current !== request) return;
      const last = pageRows.at(-1);
      if (last && pagination.keyset) cursorRef.current = { id: last.id, value: last[opts.order[0]] };
      loadedCountRef.current = replace ? pageRows.length : loadedCountRef.current + pageRows.length;
      const changes = changesDuringFetch.current;
      setRows((current) => {
        const merged = replace || !current ? pageRows : [...new Map([...current, ...pageRows].map((row) => [row.id, row])).values()];
        return changes.reduce((rows, apply) => apply(rows), merged);
      });
      pageRef.current = page;
      setHasMore(pageRows.length === requestSize);
    } catch (err) {
      if (loadingRef.current === request) setError(err);
    } finally {
      if (loadingRef.current === request) {
        loadingRef.current = null; setLoading(false);
        if (pendingRefresh.current) {
          pendingRefresh.current = false;
          void loadPage(0, true);
        }
      }
    }
  }, [tableName, key, pageSize, nextPageSize, hasMore, scopeColumn]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!enabled) return undefined;
    pageRef.current = 0; loadedCountRef.current = 0; setRows(null); setHasMore(true);
    loadPage(0, true);
    const refresh = () => {
      if (loadingRef.current) pendingRefresh.current = true;
      else void loadPage(0, true);
    };
    const scope = scopeColumn ? { column: scopeColumn, value: opts.eq[scopeColumn], reconcileOnJoin: true } : undefined;
    const off = db.subscribe([tableName], (_table, change) => {
      if (!scope || !change) return refresh();
      const apply = (current) => {
        if (!current) return current;
        const row = change.new;
        const id = row?.id ?? change.old?.id;
        const existing = current.some((item) => item.id === id);
        if (change.eventType === 'DELETE' || !Object.entries(opts.eq).every(([column, value]) => row?.[column] === value)) {
          return existing ? current.filter((item) => item.id !== id) : current;
        }
        const [column, ascending] = opts.order;
        const boundary = cursorRef.current;
        if (!existing && change.eventType === 'UPDATE' && boundary &&
          (ascending ? row[column] > boundary.value : row[column] < boundary.value)) return current;
        const next = existing ? current.map((item) => item.id === id ? row : item) : [...current, row];
        return next.sort((a, b) => (a[column] === b[column] ? 0 : a[column] > b[column] ? 1 : -1) * (ascending ? 1 : -1));
      };
      if (loadingRef.current) changesDuringFetch.current.push(apply);
      setRows(apply);
    }, scope);
    return () => {
      loadingRef.current = null;
      cursorRef.current = null;
      loadedCountRef.current = 0;
      pendingRefresh.current = false;
      off();
    };
  }, [tableName, key, enabled, scopeColumn, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMore = useCallback(() => loadPage(pageRef.current + 1), [loadPage]);
  const reload = useCallback(() => {
    if (loadingRef.current) { pendingRefresh.current = true; return; }
    pageRef.current = 0;
    cursorRef.current = null;
    setHasMore(true);
    return loadPage(0, true);
  }, [loadPage]);
  const mergeRows = useCallback((incoming) => {
    if (!incoming.length || activeList.current !== listKey) return;
    // A realtime copy may already exist, including more recent edits.
    const apply = (current) => {
      const existing = new Set(current?.map((item) => item.id));
      const added = incoming.filter((item) => !existing.has(item.id));
      return added.length ? [...(current || []), ...added] : current;
    };
    if (loadingRef.current) changesDuringFetch.current.push(apply);
    setRows(apply);
  }, [listKey]);
  return { rows, loadMore, reload, mergeRows, hasMore, loading, error };
}
