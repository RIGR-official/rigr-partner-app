import { useAppLoader, useInitialPageLoading } from './AppLoader.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from './db.js';
import { STAFF_ROLES } from './staffRoles.js';
import { AuthContext } from './authContext.js';
import { getLang, loadInterfaceTranslations, setLang } from './i18n.js';
import { MAX_SESSION_TIMER_DELAY, isSessionRejection, isTemporarySessionError, sessionIdentity, sessionRequest } from './sessionRecovery.js';

export { useAuth } from './authContext.js';

const emptyAuthState = { loading: false, session: null, profile: null, alias: null, mfa: null };

export function AuthProvider({ children }) {
  const [state, setState] = useState({ ...emptyAuthState, loading: true });
  const launchLoader = useAppLoader();
  useInitialPageLoading(state.loading);
  const stateRef = useRef(state);
  stateRef.current = state;
  const loadId = useRef(0);
  const verifiedDeadline = useRef(null);
  const rejectedSession = useRef(null);

  const expire = useCallback(session => {
    loadId.current++;
    rejectedSession.current = sessionIdentity(session);
    verifiedDeadline.current = null;
    setState(emptyAuthState);
    void db.auth.expireSession().catch(() => {});
  }, []);

  const load = useCallback(async (recheck = true) => {
    const id = ++loadId.current;
    let session;
    try {
      session = await sessionRequest(() => db.auth.getSession());
      if (id !== loadId.current) return;
      if (!session) { verifiedDeadline.current = null; setState(emptyAuthState); return; }
      if (sessionIdentity(session) === rejectedSession.current) { setState(emptyAuthState); return; }
      // Fetch only this user's profile in parallel, but never publish it until
      // the server deadline and role/MFA checks have all succeeded. Handle a
      // rejected read immediately even when deadline verification returns early.
      const profileRequest = sessionRequest(() => db.from('profiles').select({ eq: { id: session.user.id } }))
        .then(rows => ({ rows }), error => ({ error }));
      let deadline = null;
      if (db.mode !== 'demo') {
        const cached = verifiedDeadline.current;
        if (cached?.identity === sessionIdentity(session) && Date.parse(cached.deadline) <= Date.now()) { expire(session); return; }
        if (!recheck && cached?.token === session.access_token && Date.parse(cached.deadline) > Date.now()) {
          deadline = cached.deadline;
        } else {
          await db.auth.registerSessionClient();
          if (id !== loadId.current) return;
          deadline = await db.auth.sessionDeadline();
          if (id !== loadId.current) return;
          if (deadline === null || (Number.isFinite(Date.parse(deadline)) && Date.parse(deadline) <= Date.now())) { expire(session); return; }
          if (!Number.isFinite(Date.parse(deadline))) throw new Error('Could not verify the session expiry. Please retry.');
          verifiedDeadline.current = { token: session.access_token, identity: sessionIdentity(session), deadline };
        }
      }
      const profileResult = await profileRequest;
      if (profileResult.error) throw profileResult.error;
      const [profile] = profileResult.rows;
      if (id !== loadId.current) return;
      if (!profile) throw new Error('Your profile could not be loaded. Please retry or contact RIGR support.');
      const [aliasRows, mfa] = await Promise.all([
        profile.alias_id ? sessionRequest(() => db.from('alias_pool').select({ eq: { id: profile.alias_id } })).catch(() => []) : [],
        STAFF_ROLES.includes(profile.role) ? sessionRequest(() => db.auth.mfaState()) : null,
      ]);
      const alias = aliasRows[0]?.alias || null;
      if (id === loadId.current) setState({ loading: false, session, profile, alias, mfa, deadline });
    } catch (error) {
      if (id !== loadId.current) return;
      const previous = stateRef.current;
      const sameSession = !!previous.session && (!session || sessionIdentity(previous.session) === sessionIdentity(session));
      if (isSessionRejection(error) || (sameSession && previous.deadline && Date.parse(previous.deadline) <= Date.now())) { expire(session || previous.session); return; }
      const sessionError = error.code === 'PGRST202'
        ? 'Session verification is unavailable until the session database update is applied.'
        : 'Could not reconnect. Your login has been kept. Please retry when connected.';
      const keepScreen = sameSession && previous.profile && Date.parse(previous.deadline) > Date.now() && isTemporarySessionError(error);
      setState(keepScreen ? { ...previous, loading: false, session: session || previous.session, sessionError }
        : { ...emptyAuthState, session: session || previous.session, deadline: sameSession ? previous.deadline : null, recovering: true, sessionError });
    }
  }, [expire]);

  useEffect(() => {
    let scheduled;
    const schedule = (recheck = false) => { clearTimeout(scheduled); scheduled = setTimeout(() => load(recheck), 25); };
    schedule();
    const off = db.authOnChange((session, event) => {
      if (event === 'SIGNED_OUT') {
        loadId.current++; clearTimeout(scheduled); verifiedDeadline.current = null; setState(emptyAuthState);
      } else {
        if (event === 'SIGNED_IN' && sessionIdentity(session) !== sessionIdentity(stateRef.current.session)) {
          launchLoader.start();
          loadId.current++; verifiedDeadline.current = null; setState({ ...emptyAuthState, loading: true });
        }
        schedule();
      }
    });
    const onResume = () => { if (document.visibilityState === 'visible') schedule(true); };
    const onOnline = () => schedule(true);
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('pageshow', onResume);
    window.addEventListener('online', onOnline);
    return () => { loadId.current++; clearTimeout(scheduled); off(); document.removeEventListener('visibilitychange', onResume); window.removeEventListener('pageshow', onResume); window.removeEventListener('online', onOnline); };
  }, [load, launchLoader]);

  const sessionUserId = state.session?.user?.id;
  useEffect(() => {
    if (!sessionUserId) return undefined;
    return db.subscribe(['profiles'], (_table, change) => {
      if (!change || (change.new?.id ?? change.old?.id) === sessionUserId) void load(false);
    }, { column: 'id', value: sessionUserId });
  }, [load, sessionUserId]);

  useEffect(() => {
    if (!state.deadline) return undefined;
    const timer = setTimeout(() => {
      const current = stateRef.current;
      if (current.deadline !== state.deadline || sessionIdentity(current.session) !== sessionIdentity(state.session)) return;
      if (Date.parse(state.deadline) <= Date.now()) expire(current.session);
      else void load(false);
    }, Math.min(MAX_SESSION_TIMER_DELAY, Math.max(0, Date.parse(state.deadline) - Date.now())));
    return () => clearTimeout(timer);
  }, [expire, load, state.deadline, state.session]);

  useEffect(() => {
    if (!state.sessionError) return undefined;
    const timer = setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) void load(); }, 15000);
    return () => clearInterval(timer);
  }, [load, state.sessionError]);

  const profileLanguage = state.profile?.lang;
  useEffect(() => {
    if (['en', 'hi'].includes(profileLanguage) && profileLanguage !== getLang()) setLang(profileLanguage);
    if (profileLanguage === 'hi') void loadInterfaceTranslations();
  }, [state.profile?.id, profileLanguage]);

  const value = useMemo(() => {
    const role = state.profile?.role || 'vendor';
    return { ...state, refresh: load, role, isStaff: !!state.profile && STAFF_ROLES.includes(role), isAdmin: role === 'admin' || role === 'super_admin', isSuperAdmin: role === 'super_admin', isVendor: role === 'owner' || role === 'vendor' };
  }, [state, load]);
  return <AuthContext.Provider value={value}>
    {state.recovering && !state.profile ? <main className="wrap"><section className="card stack" role="alert"><h1>Reconnect to continue</h1><p>{state.sessionError}</p><button type="button" className="btn primary" onClick={() => load()}>Retry session check</button><button type="button" className="btn" onClick={() => db.auth.signOut()}>Log out</button></section></main> : <>
      {state.sessionError && state.profile && <div className="session-recovery-notice" role="status"><span>Connection interrupted. Your login is kept.</span><button type="button" className="btn small" onClick={() => load()}>Retry</button></div>}
      {children}
    </>}
  </AuthContext.Provider>;
}

// Small hook: load rows now and again whenever the table changes (this is what makes things "appear immediately").
export function useRows(tableName, opts, deps = [], enabled = true, scopeColumn, launchCritical = tableName !== 'notifications') {
  const requestGeneration = useRef(0), mounted = useRef(true);
  useEffect(() => { mounted.current=true; return () => { mounted.current=false; requestGeneration.current++; }; },[]);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const reload = useCallback(() => {
    const request=++requestGeneration.current;
    return db.from(tableName).select(opts).then((r) => { if(mounted.current&&request===requestGeneration.current){setRows(r);setError(null);} }).catch((e) => { if(mounted.current&&request===requestGeneration.current)setError(e.message); });
  }, [tableName, JSON.stringify(opts)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!enabled) return undefined;
    reload();
    let timer = null;
    const debouncedReload = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = null; reload(); }, 80);
    };
    const scope = scopeColumn ? { column: scopeColumn, value: opts.eq[scopeColumn] } : undefined;
    const off = db.subscribe([tableName], (_table, change) => {
      if (!scope || !change) return debouncedReload();
      const id = change.new?.id ?? change.old?.id;
      if (id !== scope.value) return;
      requestGeneration.current++;
      if (change.eventType === 'DELETE') setRows([]);
      else if (Object.entries(opts.eq).every(([column, value]) => change.new?.[column] === value)) setRows([change.new]);
    }, scope);
    return () => { requestGeneration.current++; if (timer) clearTimeout(timer); off(); };
  }, [reload, enabled, scopeColumn, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  useInitialPageLoading(launchCritical && enabled && rows === null && !error);
  return { rows, error, reload };
}

// Scoped subscriptions merge individual changes and reconcile on reconnect.
// Unscoped lists refresh the first page when a table changes.
export function usePagedRows(tableName, opts = {}, pageSize = 25, deps = [], enabled = true, scopeColumn, nextPageSize = pageSize, launchCritical = true) {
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
  useInitialPageLoading(launchCritical && enabled && rows === null && !error);
  return { rows, loadMore, reload, mergeRows, hasMore, loading, error };
}
