import { sessionIdentity } from './sessionRecovery.js';

// Stable per-origin storage. Browser and installed-app sessions remain separate.
// Read the previous tab-scoped cookies once; never choose between different accounts.
export function createSessionStorage({ installed = false, legacyStorageKey, storageKey, win = window, doc = document } = {}) {
  const prefix = installed ? 'rigr-installed:' : 'rigr-browser:';
  const maxAge = installed ? 10 * 365 * 86400 : 3 * 86400;
  const safe = (operation, fallback = null) => { try { return operation(); } catch { return fallback; } };
  const cookies = () => new Map(safe(() => doc.cookie, '').split(';').map(part => { const at = part.indexOf('='); return [part.slice(0, at).trim(), part.slice(at + 1)]; }));
  const name = namespace => `rigr_auth_${encodeURIComponent(namespace)}`;
  const write = (key, value, age = maxAge) => safe(() => { doc.cookie = `${key}=${value}; Max-Age=${age}; Path=/; SameSite=Lax${win.location.protocol === 'https:' ? '; Secure' : ''}`; });
  const readCookie = namespace => {
    const values = cookies(), first = name(namespace), count = Number(values.get(first + '_count'));
    if (!Number.isInteger(count) || count < 1 || count > 64) return null;
    const chunks = Array.from({ length: count }, (_, i) => values.get(first + (i ? String(i) : '')));
    if (chunks.some(chunk => chunk === undefined)) return null;
    return safe(() => decodeURIComponent(chunks.join('')));
  };
  const clearCookie = namespace => {
    const first = name(namespace);
    for (const key of cookies().keys()) if (key === first || key === first + '_count' || (key.startsWith(first) && /^\d+$/.test(key.slice(first.length)))) write(key, '', 0);
  };
  const oldKey = key => storageKey && legacyStorageKey && key.startsWith(storageKey) ? legacyStorageKey + key.slice(storageKey.length) : key;
  const legacyNamespaces = key => {
    const legacy = oldKey(key);
    if (installed) return [`rigr-installed:${legacy}`];
    const candidates = [];
    for (const key of cookies().keys()) {
      if (!key.startsWith('rigr_auth_') || !key.endsWith('_count')) continue;
      const decoded = safe(() => decodeURIComponent(key.slice(10, -6)));
      if (decoded?.startsWith(prefix) && decoded.endsWith(':' + legacy)) candidates.push(decoded);
    }
    const tab = safe(() => win.sessionStorage.getItem('rigr_browser_tab_id'));
    if (tab) candidates.unshift(`${prefix}${tab}:${legacy}`);
    return [...new Set(candidates)];
  };
  const clearLegacy = key => {
    for (const namespace of legacyNamespaces(key)) {
      if (namespace === prefix + key) continue;
      clearCookie(namespace);
      safe(() => win.sessionStorage.removeItem(namespace));
      safe(() => win.localStorage.removeItem(namespace));
    }
  };
  const markMigrated = (namespace, value = '1') => {
    safe(() => win.localStorage.setItem(namespace + ':migrated', value));
    write(name(namespace) + '_migrated', value);
  };
  const storage = {
    getItem(key) {
      const namespace = prefix + key;
      const marker = cookies().get(name(namespace) + '_migrated') || safe(() => win.localStorage.getItem(namespace + ':migrated'));
      if (marker === 'out') return null;
      const current = readCookie(namespace) || safe(() => win.localStorage.getItem(namespace));
      if (current) return current;
      if (safe(() => win.localStorage.getItem(namespace + ':migrated')) || cookies().has(name(namespace) + '_migrated')) return null;
      const values = legacyNamespaces(key).map(legacy => readCookie(legacy) || safe(() => win.sessionStorage.getItem(legacy)) || safe(() => win.localStorage.getItem(legacy))).filter(Boolean);
      const tab = safe(() => win.sessionStorage.getItem('rigr_browser_tab_id'));
      const currentTab = tab && `${prefix}${tab}:${oldKey(key)}`;
      const chosen = currentTab && (readCookie(currentTab) || safe(() => win.sessionStorage.getItem(currentTab)));
      const unique = [...new Set(values)];
      const value = chosen || (unique.length === 1 ? unique[0] : null);
      if (value) storage.setItem(key, value);
      return value;
    },
    setItem(key, value) {
      const namespace = prefix + key, encoded = encodeURIComponent(value), first = name(namespace);
      const identity = safe(() => sessionIdentity(JSON.parse(value)));
      const blocked = safe(() => decodeURIComponent(cookies().get(first + '_blocked') || '')) || safe(() => win.localStorage.getItem(namespace + ':blocked'));
      // A refresh already in flight at logout cannot put that session back.
      // A genuinely new login has a new server session ID and is accepted.
      if (identity && identity === blocked) return;
      const persisted = safe(() => { win.localStorage.setItem(namespace, value); return win.localStorage.getItem(namespace) === value; }, false);
      clearCookie(namespace);
      const chunks = Array.from({ length: Math.ceil(encoded.length / 3000) }, (_, i) => encoded.slice(i * 3000, (i + 1) * 3000));
      chunks.forEach((chunk, i) => write(first + (i ? String(i) : ''), chunk));
      write(first + '_count', String(chunks.length));
      if (!persisted && readCookie(namespace) !== value) throw new Error('Login storage is unavailable. Allow site storage and try again.');
      markMigrated(namespace);
      clearLegacy(key);
    },
    removeItem(key) {
      const namespace = prefix + key;
      const previous = readCookie(namespace) || safe(() => win.localStorage.getItem(namespace));
      const identity = safe(() => sessionIdentity(JSON.parse(previous)));
      if (identity) {
        safe(() => win.localStorage.setItem(namespace + ':blocked', identity));
        write(name(namespace) + '_blocked', encodeURIComponent(identity));
      }
      // Tombstones stop an old cookie from restoring a manually logged-out session.
      markMigrated(namespace, 'out');
      safe(() => win.localStorage.removeItem(namespace));
      clearCookie(namespace);
      clearLegacy(key);
    },
  };
  return storage;
}
