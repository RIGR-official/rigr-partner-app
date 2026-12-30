import { useEffect, useRef, useState } from 'react';
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export default function useImageZoom({ resetKey, enabled = true, onSwipe }) {
  const stage = useRef(null), current = useRef({ scale: 1, x: 0, y: 0 }), gesture = useRef(null), lastTap = useRef(null);
  const [view, setView] = useState(current.current);
  const apply = (next) => {
    const box = stage.current?.getBoundingClientRect();
    const boundedScale = clamp(next.scale, 1, 5);
    const scale = boundedScale < 1.001 ? 1 : boundedScale > 4.999 ? 5 : boundedScale;
    const value = { scale, x: clamp(next.x, -(box?.width || 0) * (scale - 1) / 2, (box?.width || 0) * (scale - 1) / 2), y: clamp(next.y, -(box?.height || 0) * (scale - 1) / 2, (box?.height || 0) * (scale - 1) / 2) };
    current.current = value; setView(value);
  };
  const reset = () => { gesture.current = null; lastTap.current = null; apply({ scale: 1, x: 0, y: 0 }); };
  const zoom = (factor) => apply({ ...current.current, scale: current.current.scale * factor });
  useEffect(reset, [resetKey]); // Each image starts fitted; no stale panning on gallery navigation.
  useEffect(() => {
    const element = stage.current;
    if (!element || !enabled) return;
    const wheel = event => { event.preventDefault(); zoom(Math.exp(-clamp(event.deltaY, -100, 100) * .003)); };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [enabled, resetKey]);
  const point = touch => ({ x: touch.clientX, y: touch.clientY });
  const midpoint = touches => ({ x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2 });
  const distance = touches => Math.hypot(touches[1].clientX - touches[0].clientX, touches[1].clientY - touches[0].clientY);
  const begin = touches => {
    if (!enabled || !touches.length) return;
    gesture.current = { start: touches.length > 1 ? midpoint(touches) : point(touches[0]), view: { ...current.current }, distance: touches.length > 1 ? distance(touches) : 0, multi: touches.length > 1 };
  };
  const handlers = {
    onDoubleClick: event => { if (!enabled) return; event.preventDefault(); current.current.scale > 1 ? reset() : zoom(2); },
    onTouchStart: event => begin(event.touches),
    onTouchMove: event => {
      const g = gesture.current; if (!enabled || !g || !event.touches.length) return;
      if ((event.touches.length > 1) !== g.multi) { begin(event.touches); return; }
      const p = g.multi ? midpoint(event.touches) : point(event.touches[0]);
      if (g.multi) apply({ scale: g.view.scale * distance(event.touches) / Math.max(1, g.distance), x: g.view.x + p.x - g.start.x, y: g.view.y + p.y - g.start.y });
      else if (g.view.scale > 1) apply({ ...g.view, x: g.view.x + p.x - g.start.x, y: g.view.y + p.y - g.start.y });
    },
    onTouchCancel: () => { gesture.current = null; lastTap.current = null; },
    onTouchEnd: event => {
      const g = gesture.current; gesture.current = null;
      if (!g || g.multi || event.touches.length || !event.changedTouches.length) return;
      const p = point(event.changedTouches[0]), x = p.x - g.start.x, y = p.y - g.start.y;
      if (g.view.scale === 1 && Math.abs(x) > 50 && Math.abs(x) > Math.abs(y) * 1.3) { lastTap.current = null; onSwipe?.(x < 0 ? 1 : -1); }
      else if (Math.hypot(x, y) < 12) {
        const previous = lastTap.current;
        if (previous && Date.now() - previous.time < 300 && Math.hypot(p.x - previous.x, p.y - previous.y) < 30) { current.current.scale > 1 ? reset() : zoom(2); lastTap.current = null; }
        else lastTap.current = { ...p, time: Date.now() };
      }
    },
    onPointerDown: event => { if (!enabled || event.pointerType === 'touch' || event.button !== 0 || current.current.scale === 1) return; gesture.current = { start: point(event), view: { ...current.current } }; event.currentTarget.setPointerCapture(event.pointerId); },
    onPointerMove: event => { const g = gesture.current; if (!g || event.pointerType === 'touch' || !event.currentTarget.hasPointerCapture(event.pointerId)) return; apply({ ...g.view, x: g.view.x + event.clientX - g.start.x, y: g.view.y + event.clientY - g.start.y }); },
    onPointerUp: event => { if (event.pointerType !== 'touch') gesture.current = null; },
    onPointerCancel: () => { gesture.current = null; },
    onDragStart: event => event.preventDefault(),
  };
  const onKeyDown = event => {
    if (!enabled || event.ctrlKey || event.metaKey || event.target.closest('input,textarea,select,[contenteditable=true]')) return;
    if (['+', '=', '-', '0'].includes(event.key)) { event.preventDefault(); event.key === '0' ? reset() : zoom(event.key === '-' ? 1 / 1.25 : 1.25); }
  };
  return { stage, view, reset, zoom, handlers, onKeyDown, imageStyle: { transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')' } };
}
