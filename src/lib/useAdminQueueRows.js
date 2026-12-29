import { useInitialPageLoading } from './AppLoader.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from './db.js';
import { loadAdminQueueRows } from './adminQueueFilters.js';

export function useAdminQueueRows(table, options = {}) {
  const [rows, setRows] = useState(null), [error, setError] = useState(null);
  const active = useRef(false), generation = useRef(0);
  const latestRows = useRef(rows); latestRows.current = rows;
  const key = JSON.stringify(options);
  const reload = useCallback(async () => {
    const request = ++generation.current;
    try { const next = await loadAdminQueueRows(db, table, JSON.parse(key));
      if (active.current && request === generation.current) { setRows(next); setError(null); }
    } catch (cause) { if (active.current && request === generation.current) setError(cause.message || 'Could not load requests.'); }
  }, [table, key]);
  useEffect(() => { active.current = true; setRows(null); setError(null); void reload();let timer;
    const off = db.subscribe([table], () => { clearTimeout(timer); timer = setTimeout(reload, 80); });
    return () => { active.current = false; generation.current++; clearTimeout(timer); off(); };
  }, [table,reload]);
  const reconcile = useCallback(row => {
    if (!active.current) return;
    if (latestRows.current === null) { void reload(); return; }
    generation.current++;
    const options = JSON.parse(key);
    const matches = Object.entries(options.eq||{}).every(([column,value])=>Array.isArray(value)?value.includes(row[column]):row[column]===value)
      && Object.entries(options.neq||{}).every(([column,value])=>row[column]!==value);
    setRows(current => current === null ? current : matches
      ? current.some(item=>item.id===row.id)?current.map(item=>item.id===row.id?row:item):[...current,row]
      : current.filter(item=>item.id!==row.id));
  },[key,reload]);
  useInitialPageLoading(rows === null && !error);
  return { rows, error, reload, reconcile };
}
