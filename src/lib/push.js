import { VAPID_PUBLIC_KEY, DEMO } from './config.js';
import { db } from './db.js';

const b64ToU8 = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const pushPermission = () => (pushSupported() ? Notification.permission : 'unsupported');

// Must be called from a tap (iPhone requires this). Asks permission, then saves this device's push address.
export async function enablePush(userId) {
  if (!pushSupported()) return { ok: false, reason: 'unsupported' };
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, reason: perm };
  if (DEMO || !VAPID_PUBLIC_KEY) return { ok: true, demo: true };
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(VAPID_PUBLIC_KEY) }));
  const j = sub.toJSON();
  await db.from('push_subscriptions').insert({ user_id: userId, endpoint: j.endpoint, keys: j.keys });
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
