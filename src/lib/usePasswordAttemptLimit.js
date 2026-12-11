import { useEffect, useState } from 'react';

const STORAGE_KEY = 'rigr_password_wait';

export function usePasswordAttemptLimit(email) {
  const address = email.trim().toLowerCase();
  const [lock, setLock] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY)); } catch { return null; }
  });
  const [now, setNow] = useState(Date.now);
  const deadline = lock?.address === address ? lock.deadline : 0;
  const seconds = Math.max(0, Math.ceil((deadline - Math.max(Date.now(), now)) / 1000));

  const locked = seconds > 0;
  useEffect(() => {
    if (!locked) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [locked]);

  const messageFor = (error) => {
    if (Number.isInteger(error.retryAfter) && error.retryAfter > 0) {
      const next = { address, deadline: Date.now() + error.retryAfter * 1000 };
      setLock(next);
      try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return '';
    }
    if (error.attemptsLeft === 2) return 'Incorrect email or password. 2 attempts left.';
    if (error.attemptsLeft === 1) return 'Incorrect email or password. 1 attempt left.';
    if (error.status === 429) return 'Too many sign-in requests. Please wait and try again.';
    return /invalid/i.test(error.message) ? 'Email or password is not correct.' : error.message;
  };
  const timerText = seconds ? `Try again in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}.` : '';
  return { seconds, timerText, messageFor };
}
