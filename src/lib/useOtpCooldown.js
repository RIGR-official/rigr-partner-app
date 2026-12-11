import { useEffect, useState } from 'react';
import { OTP_RESEND_SECONDS } from '../../shared/otpPolicy.js';

export function useOtpCooldown() {
  const [deadline, setDeadline] = useState(0);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (!deadline) return;
    let timer;
    const tick = () => {
      const milliseconds = deadline - Date.now();
      const remaining = Math.max(0, Math.ceil(milliseconds / 1000));
      setWait(remaining);
      if (remaining > 0) timer = setTimeout(tick, milliseconds - (remaining - 1) * 1000);
    };
    tick();
    return () => clearTimeout(timer);
  }, [deadline]);

  const startCooldown = () => {
    setWait(OTP_RESEND_SECONDS);
    setDeadline(Date.now() + OTP_RESEND_SECONDS * 1000);
  };
  return [wait, startCooldown];
}
