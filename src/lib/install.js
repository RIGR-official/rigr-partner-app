// "Add to home screen" banner: shown on every third open (3rd, 6th, 9th...), only if the app is not installed.
const COUNT_KEY = 'rigr_opens';
const SESSION_KEY = 'rigr_open_counted';
const DONE_KEY = 'rigr_install_done';
let deferred = null;
const subs = new Set();

export const isStandalone = () =>
  (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
  (typeof navigator !== 'undefined' && navigator.standalone === true);
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInAppBrowser = () => /FBAN|FBAV|Instagram|WhatsApp|Line\/|Twitter|LinkedInApp|Snapchat/i.test(navigator.userAgent);

export function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; subs.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => { try { localStorage.setItem(DONE_KEY, '1'); } catch { /* ignore */ } deferred = null; subs.forEach((f) => f()); });
}
export const onInstallChange = (f) => { subs.add(f); return () => subs.delete(f); };
export const canPromptNatively = () => !!deferred;

// An "open" is a fresh start of the app (not a tap inside it). Counted once per browser session.
export function countOpen() {
  try {
    if (sessionStorage.getItem(SESSION_KEY)) return Number(localStorage.getItem(COUNT_KEY) || 0);
    const n = Number(localStorage.getItem(COUNT_KEY) || 0) + 1;
    localStorage.setItem(COUNT_KEY, String(n));
    sessionStorage.setItem(SESSION_KEY, '1');
    return n;
  } catch { return 0; }
}

export function shouldShowBanner(openCount) {
  try { if (localStorage.getItem(DONE_KEY) === '1') return false; } catch { /* ignore */ }
  if (isStandalone()) return false;
  return openCount > 0 && openCount % 3 === 0;
}

export async function installNow() {
  if (!deferred) return false;
  deferred.prompt();
  const r = await deferred.userChoice.catch(() => null);
  deferred = null;
  if (r?.outcome === 'accepted') { try { localStorage.setItem(DONE_KEY, '1'); } catch { /* ignore */ } }
  return r?.outcome === 'accepted';
}
export function markAlreadyAdded() { try { localStorage.setItem(DONE_KEY, '1'); } catch { /* ignore */ } }

// On Android, ask the browser whether the app is installed even when opened in a normal tab.
export async function alreadyInstalledOnAndroid() {
  try {
    if (!navigator.getInstalledRelatedApps) return false;
    const apps = await navigator.getInstalledRelatedApps();
    return apps.length > 0;
  } catch { return false; }
}
