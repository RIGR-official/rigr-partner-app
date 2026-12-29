const stable = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])) : item);
const copy = value => typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));

// Coalesce concurrent reads only. Completed responses are never cached.
export function createReadCoordinator({ now = Date.now, maxSharedAge = 2000 } = {}) {
  const pending = new Map(), versions = new Map(); let epoch = 0;
  return {
    run(table, operation, options, read) {
      if (options?.filter || options?.signal) return Promise.resolve().then(read);
      const key = stable([epoch,table,versions.get(table)||0,operation,options||{}]);
      if (!pending.has(key) || now()-pending.get(key).started>maxSharedAge) {
        const entry = {started:now()};
        entry.request = Promise.resolve().then(read).finally(()=>{if(pending.get(key)===entry)pending.delete(key);});
        pending.set(key,entry);
      }
      return pending.get(key).request.then(copy);
    },
    invalidate(table) { versions.set(table,(versions.get(table)||0)+1); },
    clear() { epoch++; pending.clear(); versions.clear(); },
  };
}
