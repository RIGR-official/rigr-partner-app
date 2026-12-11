import { VAPID_PUBLIC_KEY, DEMO } from './config.js';
import { db } from './db.js';

const b64ToU8 = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const pushPermission = () => (pushSupported() ? Notification.permission : 'unsupported');

export async function hasPhonePush(userId) {
  if (DEMO || !VAPID_PUBLIC_KEY || pushPermission() !== 'granted') return false;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return false;
  const rows = await db.from('push_subscriptions').select({ eq: { user_id: userId, endpoint: subscription.endpoint }, limit: 1 });
  return rows.length > 0;
}

// Must be called from a tap (iPhone requires this). Asks permission, then saves this device's push address.
export async function enablePush(userId) {
  if (!pushSupported()) return { ok: false, reason: 'unsupported' };
  if (DEMO || !VAPID_PUBLIC_KEY.trim()) return { ok: false, reason: 'unconfigured' };
  const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (perm !== 'granted') return { ok: false, reason: perm };
  if (!(await navigator.serviceWorker.getRegistration())) await navigator.serviceWorker.register('/sw.js');
  let timer;
  let reg;
  try {
    reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The app is still preparing notifications.')), 10000); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  const applicationServerKey = b64ToU8(VAPID_PUBLIC_KEY.trim());
  let sub = await reg.pushManager.getSubscription();
  const oldKey = sub?.options.applicationServerKey && new Uint8Array(sub.options.applicationServerKey);
  if (oldKey && (oldKey.length !== applicationServerKey.length || oldKey.some((byte, i) => byte !== applicationServerKey[i]))) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  const { endpoint, keys } = sub.toJSON();
  const eq = { user_id: userId, endpoint };
  const rows = await db.from('push_subscriptions').select({ eq, limit: 1 });
  if (rows.length) await db.from('push_subscriptions').update({ keys }, { eq });
  else await db.from('push_subscriptions').insert({ ...eq, keys });
  return { ok: true };
}

export async function sendMobileNotification(title, body, { url = '/app/me', urgent = false } = {}) {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg?.showNotification) {
        await reg.showNotification(title, { body, data: { url, urgent }, requireInteraction: !!urgent, tag: urgent ? 'rigr-urgent' : undefined });
        return;
      }
    }
    const note = new Notification(title, { body, requireInteraction: !!urgent, tag: urgent ? 'rigr-urgent' : undefined });
    note.onclick = () => { note.close(); window.location.assign(url); };
  } catch { /* ignore notification errors */ }
}
