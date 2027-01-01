import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animateExcavator } from '../lib/excavatorAnimation.js';
import { t, useLang } from '../lib/i18n.js';
import RigrExcavatorIllustration from './RigrExcavatorIllustration.jsx';

export default function RigrExcavatorLoader({
  size = 340, message = 'Getting everything ready...', visible = true,
  fullScreen = false, className = '',
}) {
  useLang();
  const svgRef = useRef(null), boomRef = useRef(null), stickRef = useRef(null);
  const bucketRef = useRef(null), payloadRef = useRef(null), mudRef = useRef(null);
  const regionRef = useRef(null);
  const [mounted, setMounted] = useState(visible);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    setSlow(false);
    if (!visible) return;
    const timer = setTimeout(() => setSlow(true), 12000);
    return () => clearTimeout(timer);
  }, [visible, message]);

  useEffect(() => {
    if (visible) { setMounted(true); return; }
    const timer = setTimeout(() => setMounted(false), 300);
    return () => clearTimeout(timer);
  }, [visible]);

  useEffect(() => {
    if (!mounted || !visible) return;
    return animateExcavator({
      boom: boomRef.current, stick: stickRef.current,
      bucket: bucketRef.current, payload: payloadRef.current, mudGroup: mudRef.current,
    });
  }, [mounted, visible]);

  useLayoutEffect(() => {
    if (!mounted || !fullScreen) return;
    const focus = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    regionRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = overflow;
      if (focus?.isConnected) focus.focus?.({ preventScroll: true });
    };
  }, [mounted, fullScreen]);

  if (!mounted) return null;
  return <div ref={regionRef} tabIndex={-1}
    className={`rigr-excavator-loader ${fullScreen ? 'is-fullscreen' : ''} ${visible ? '' : 'is-leaving'} ${className}`}
    style={{ '--excavator-size': typeof size === 'number' ? `${size}px` : size }}
    role="region" aria-label={t('Application processing')}>
    <RigrExcavatorIllustration {...{ svgRef, boomRef, stickRef, bucketRef, payloadRef, mudRef }} />
    <p className="rigr-excavator-message" role="status" aria-live="polite" aria-atomic="true">{t(slow ? 'Your checks are still running. Please keep this page open.' : message)}</p>
    <div className="rigr-excavator-track" aria-hidden="true"><span /></div>
  </div>;
}
