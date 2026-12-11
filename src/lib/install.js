// "Add to home screen" banner: shown on every third open (3rd, 6th, 9th...), only if the app is not installed.
const COUNT_KEY = 'rigr_opens';
const SESSION_KEY = 'rigr_open_counted';
const DONE_KEY = 'rigr_install_done';
let deferred = null;
let installed = false;
const subs = new Set();

export const isStandalone = () =>
  (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
  (typeof navigator !== 'undefined' && navigator.standalone === true);
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInAppBrowser = () => /FBAN|FBAV|Instagram|WhatsApp|Line\/|Twitter|LinkedInApp|Snapchat/i.test(navigator.userAgent);

export function initInstall() {
  if (isStandalone()) markAlreadyAdded();
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    if (isInstalled()) return;
    deferred = e;
    subs.forEach((f) => f());
  });
  window.addEventListener('appinstalled', markAlreadyAdded);
  window.addEventListener('storage', (event) => {
    if (event.key === DONE_KEY && event.newValue === '1') markAlreadyAdded();
  });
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
  return !isInstalled() && openCount > 0 && openCount % 3 === 0;
}

export function isInstalled() {
  if (installed || isStandalone()) return true;
  try { return localStorage.getItem(DONE_KEY) === '1'; } catch { return false; }
}

export async function installNow() {
  const prompt = deferred;
  if (!prompt) return false;
  deferred = null;
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice?.outcome === 'accepted') markAlreadyAdded();
  } catch { /* A browser can withdraw the install prompt. */ }
  subs.forEach((f) => f());
  return isInstalled();
}

export function markAlreadyAdded() {
  installed = true;
  deferred = null;
  try { localStorage.setItem(DONE_KEY, '1'); } catch { /* ignore */ }
  subs.forEach((f) => f());
}

// On Android, ask the browser whether the app is installed even when opened in a normal tab.
export async function alreadyInstalledOnAndroid() {
  try {
    if (!navigator.getInstalledRelatedApps) return false;
    const apps = await navigator.getInstalledRelatedApps();
    const manifest = new URL('/manifest.webmanifest', window.location.origin).href;
    return apps.some((app) => app.platform === 'webapp' && app.url === manifest);
  } catch { return false; }
}
