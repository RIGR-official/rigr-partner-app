// Launch-only coordination. Routine reads never activate an idle loader.
export function createAppLoaderStore({ timeout = 30000, frame = callback => requestAnimationFrame(callback), cancelFrame = id => cancelAnimationFrame(id), later = setTimeout, cancelLater = clearTimeout } = {}) {
  let phase = 'loading', mounted = false, watchdog, exitTimer, firstFrame, secondFrame;
  const pending = new Set(), listeners = new Set();
  const notify = () => listeners.forEach(listener => listener());
  const cancelReady = () => { cancelFrame(firstFrame); cancelFrame(secondFrame); };
  const clearTimers = () => { cancelReady(); cancelLater(watchdog); cancelLater(exitTimer); };
  const fail = () => { if (phase === 'idle') return; clearTimers(); phase = 'error'; notify(); };
  const check = () => {
    cancelReady();
    if (!mounted || phase !== 'loading' || pending.size) return;
    // Let destination layout/passive effects register their work before exiting.
    firstFrame = frame(() => { secondFrame = frame(() => {
      if (phase !== 'loading' || pending.size || !mounted) return;
      cancelLater(watchdog); phase = 'exiting'; notify();
      exitTimer = later(() => { phase = 'idle'; notify(); }, 300);
    }); });
  };
  const arm = () => { cancelLater(watchdog); watchdog = later(fail, timeout); };
  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => phase,
    mount() { mounted = true; if (phase === 'loading') arm(); check(); return () => { mounted = false; clearTimers(); }; },
    start() { if (phase === 'loading') return; clearTimers(); pending.clear(); phase = 'loading'; if (mounted) arm(); notify(); check(); },
    begin() {
      if (phase !== 'loading' && phase !== 'exiting') return () => {};
      if (phase === 'exiting') { cancelLater(exitTimer); phase = 'loading'; arm(); notify(); }
      cancelReady(); const token = Symbol(); pending.add(token); let done = false;
      return () => { if (done) return; done = true; pending.delete(token); check(); };
    },
    fail,
  };
}
