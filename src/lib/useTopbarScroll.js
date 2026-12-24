import { useEffect } from 'react';

export function useTopbarScroll(routeKey) {
  useEffect(() => {
    const positions = new Map([[window, { y: Math.max(0, window.scrollY), height: window.innerHeight }]]);
    let activeSource, direction = 0, distance = 0;
    const setHidden = hidden => document.querySelectorAll('.topbar').forEach(bar => bar.classList.toggle('topbar-hidden', hidden));
    setHidden(false);
    const onScroll = event => {
      const target = event.target;
      const isWindow = [window, document, document.documentElement, document.body].includes(target);
      const source = isWindow ? window : target instanceof HTMLElement && target.matches('.shell > main.wrap') ? target : null;
      if (!source) return;
      const main = document.querySelector('.shell > main.wrap');
      // Profile uses an inner scroll area. Its scroll position, not window.scrollY,
      // determines direction; ignore incidental document events in that layout.
      if (isWindow && main && ['auto', 'scroll'].includes(getComputedStyle(main).overflowY)) return;
      const y = Math.max(0, isWindow ? window.scrollY || document.documentElement.scrollTop : source.scrollTop);
      const height = isWindow ? window.innerHeight : source.clientHeight;
      const previous = positions.get(source) || { y: 0, height };
      positions.set(source, { y, height });
      const delta = y - previous.y;
      // Expanding the inner scroll area may clamp scrollTop at its bottom.
      // That layout correction must not be mistaken for an upward gesture.
      if (!isWindow && height > previous.height && delta < 0 &&
          y >= source.scrollHeight - height - 1 && -delta <= height - previous.height + 2) return;
      if (y <= 4) { direction = 0; distance = 0; setHidden(false); return; }
      if (Math.abs(delta) < 1) return;
      if (activeSource !== source || Math.sign(delta) !== direction) {
        activeSource = source; direction = Math.sign(delta); distance = 0;
      }
      distance += Math.abs(delta);
      if (distance >= 12) { setHidden(direction > 0); distance = 0; }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('scroll', onScroll, true);
      setHidden(false);
    };
  }, [routeKey]);
}
