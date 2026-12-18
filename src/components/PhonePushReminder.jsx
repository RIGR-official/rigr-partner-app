import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DEMO, VAPID_PUBLIC_KEY } from '../lib/config.js';
import { isStandalone } from '../lib/install.js';
import { enablePush, hasPhonePush, pushPermission } from '../lib/push.js';

export default function PhonePushReminder({ userId }) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dismissKey = `rigr_push_setup_snoozed:${userId}`;

  useEffect(() => {
    if (DEMO || !VAPID_PUBLIC_KEY.trim() || !isStandalone() || !['default', 'granted'].includes(pushPermission())) {
      return undefined;
    }
    let active = true;
    // Permission already granted: reconnect this device automatically without
    // displaying another permission prompt. New permissions require a tap.
    if (pushPermission() === 'granted') {
      enablePush(userId).then((result) => { if (active) setVisible(!result.ok); })
        .catch(() => { if (active) setVisible(true); });
      return () => { active = false; };
    }
    try { if (sessionStorage.getItem(dismissKey) === '1') return undefined; } catch { /* optional storage */ }
    hasPhonePush(userId).then((enabled) => { if (active) setVisible(!enabled); })
      .catch(() => { if (active) setVisible(true); });
    return () => { active = false; };
  }, [dismissKey, userId]);

  if (!visible) return null;

  const turnOn = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await enablePush(userId);
      if (result.ok) setVisible(false);
      else if (result.reason === 'denied') setError('Allow RIGR notifications in your phone settings.');
      else setError('Allow notifications when prompted. You can also turn them on in Me.');
    } catch {
      setError('Could not register this device. Try again or check your notification settings.');
    } finally {
      setBusy(false);
    }
  };
  const dismiss = () => {
    try { sessionStorage.setItem(dismissKey, '1'); } catch { /* optional storage */ }
    setVisible(false);
  };

  return <section className="card stack" aria-label="Phone notifications">
    <p className="small">Allow notifications for your account, machines, requests, and replies—even when RIGR is closed.</p>
    {error && <p className="field-error" role="alert">{error} <Link to="/app/me">Notification settings</Link></p>}
    <div className="row wrap-r">
      <button type="button" className="btn small primary" disabled={busy} onClick={turnOn}>{busy ? 'Turning on…' : 'Allow account notifications'}</button>
      <button type="button" className="btn small" disabled={busy} onClick={dismiss}>Not now</button>
    </div>
  </section>;
}
