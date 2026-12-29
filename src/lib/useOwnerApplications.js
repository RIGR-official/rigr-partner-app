import { useInitialPageLoading } from './AppLoader.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from './db.js';
import { loadOwnerApplications } from './ownerApplications.js';

export function useOwnerApplications(enabled) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const active = useRef(false);
  const generation = useRef(0);
  const reload = useCallback(async () => {
    const request = ++generation.current;
    try {
      const next = await loadOwnerApplications(db);
      if (active.current && request === generation.current) { setRows(next); setError(null); }
    } catch (cause) {
      if (active.current && request === generation.current) setError(cause.message || 'Could not load owner applications.');
    }
  }, []);
  useEffect(() => {
    if (!enabled) return;
    active.current = true;
    void reload();
    let timer;
    const off = db.subscribe(['profiles'], () => {
      clearTimeout(timer);
      timer = setTimeout(reload, 80);
    });
    return () => { active.current = false; generation.current++; clearTimeout(timer); off(); };
  }, [enabled, reload]);
  useInitialPageLoading(enabled && rows === null && !error);
  return { rows, error, reload };
}
