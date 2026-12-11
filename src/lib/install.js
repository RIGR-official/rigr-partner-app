const DONE_KEY = 'rigr_install_done';
const DISMISSED_KEY = 'rigr_install_prompt_hidden';
let deferred = null;
let installed = false;
let dismissed = false;
const subs = new Set();

export const isStandalone = () =>
  (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
  (typeof navigator !== 'undefined' && navigator.standalone === true);
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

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
    if (event.key === DISMISSED_KEY && event.newValue === '1') dismissInstallOffer();
  });
}
export const onInstallChange = (f) => { subs.add(f); return () => subs.delete(f); };

export function canPromptNatively() {
  if (!deferred || dismissed || isInstalled()) return false;
  try { return localStorage.getItem(DISMISSED_KEY) !== '1'; } catch { return true; }
}

export function dismissInstallOffer() {
  dismissed = true;
  try { localStorage.setItem(DISMISSED_KEY, '1'); } catch { /* ignore */ }
  subs.forEach((f) => f());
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
    else if (choice?.outcome === 'dismissed') dismissInstallOffer();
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
