import { VAPID_PUBLIC_KEY, DEMO } from './config.js';
import { db } from './db.js';

const b64ToU8 = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const pushPermission = () => (pushSupported() ? Notification.permission : 'unsupported');
const usesServerKey = (subscription, key) => {
  const existing = subscription.options?.applicationServerKey;
  if (!existing) return true;
  const bytes = new Uint8Array(existing);
  return bytes.length === key.length && bytes.every((byte, i) => byte === key[i]);
};

async function bindPushAccount(registration, userId) {
  const worker = registration.active;
  if (!worker) throw new Error('Notifications are still preparing. Please try again.');
  await new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => { channel.port1.close(); reject(new Error('Could not secure notification delivery for this account.')); }, 5000);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer); channel.port1.close();
      if (event.data?.ok) resolve(); else reject(new Error('Could not secure notification delivery for this account.'));
    };
    worker.postMessage({ type: 'RIGR_PUSH_ACCOUNT', userId }, [channel.port2]);
  });
}

export async function disablePhonePush() {
  if (!pushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return;
  // Clear the display binding first so queued messages from this account are
  // suppressed even if unsubscribing or database cleanup fails offline.
  await bindPushAccount(registration, null);
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    await subscription.unsubscribe();
    await db.from('push_subscriptions').delete({ eq: { endpoint: subscription.endpoint } });
  }
  const notifications = await registration.getNotifications();
  notifications.forEach((notification) => notification.close());
}

export async function hasPhonePush(userId) {
  if (DEMO || !VAPID_PUBLIC_KEY || pushPermission() !== 'granted') return false;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription || !usesServerKey(subscription, b64ToU8(VAPID_PUBLIC_KEY.trim()))) return false;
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
  if (sub && !usesServerKey(sub, applicationServerKey)) {
    await sub.unsubscribe();
    sub = null;
  }
  if (sub) {
    const owned = await db.from('push_subscriptions').select({ eq: { user_id: userId, endpoint: sub.endpoint }, limit: 1 });
    if (!owned.length) {
      await bindPushAccount(reg, null);
      await sub.unsubscribe();
      sub = null;
    }
  }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  const { endpoint, keys } = sub.toJSON();
  const eq = { user_id: userId, endpoint };
  const registrations = db.from('push_subscriptions');
  const rows = await registrations.select({ eq, limit: 1 });
  if (rows.length) { await bindPushAccount(reg, userId); return { ok: true, endpoint }; }
  try {
    const [saved] = await registrations.insert({ ...eq, keys });
    if (!saved?.id) throw new Error('Device subscription could not be confirmed.');
  } catch (error) {
    // Another window may have completed the same device registration first.
    if (!(await registrations.select({ eq, limit: 1 })).length) {
      // A shared phone may still have a subscription owned by another login.
      // Revoke that endpoint rather than moving someone else's database row.
      await bindPushAccount(reg, null);
      await sub.unsubscribe();
      throw error;
    }
  }
  await bindPushAccount(reg, userId);
  return { ok: true, endpoint };
}
