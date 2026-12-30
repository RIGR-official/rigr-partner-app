import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t, useLang } from '../lib/i18n.js';
import useImageZoom from './useImageZoom.js';
import ImageZoomControls from './ImageZoomControls.jsx';
const direct = item => item.src;
// Callers supply their existing authorized URL resolver, or an already loaded local image.
export default function ImageViewer({ items, initialIndex = 0, resolveUrl = direct, onClose }) {
  useLang();
  const [index, setIndex] = useState(Math.min(initialIndex, items.length - 1)), [source, setSource] = useState(null), [retry, setRetry] = useState(0);
  const dialog = useRef(null), item = items[index], key = JSON.stringify([index, item?.path || item?.src, retry]);
  const step = delta => setIndex(value => (value + delta + items.length) % items.length);
  const zoom = useImageZoom({ resetKey: key, onSwipe: items.length > 1 ? step : undefined });
  const current = source?.key === key ? source : null;
  useEffect(() => { const focus = document.activeElement, overflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; dialog.current?.showModal(); return () => { document.body.style.overflow = overflow; if (focus?.isConnected) focus.focus(); }; }, []);
  useEffect(() => { let active = true; Promise.resolve().then(() => resolveUrl(item)).then(src => { if (!src) throw Error(t('Could not open the document.')); if (active) setSource({ key, src }); }).catch(error => { if (active) setSource({ key, error: error.message }); }); return () => { active = false; }; }, [key]);
  return createPortal(<dialog ref={dialog} className="machine-media-modal" aria-label={t('Image preview')} onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => {
    zoom.onKeyDown(event); if (zoom.view.scale === 1 && items.length > 1 && ['ArrowLeft','ArrowRight'].includes(event.key)) { event.preventDefault(); step(event.key === 'ArrowRight' ? 1 : -1); }
  }}>
    <header className="machine-media-heading"><h2>{t('Image preview')}</h2><button type="button" className="btn small" autoFocus aria-label={t('Close')} onClick={onClose}>×</button></header>
    <div ref={zoom.stage} className={'machine-media-stage is-zoomable' + (zoom.view.scale > 1 ? ' is-zoomed' : '')} {...zoom.handlers}>
      {current?.src && !current.error && <img src={current.src} alt={item.alt || t('Photo')} style={zoom.imageStyle} draggable={false} onError={() => setSource({ key, error: t('Could not display this image. Try again or open the original.') })} />}
      {!current && <p role="status">{t('Preparing document…')}</p>}
      {current?.error && <div className="machine-media-feedback" role="alert"><p>{current.error}</p><button type="button" className="btn" onClick={() => setRetry(value => value + 1)}>{t('Retry')}</button></div>}
    </div>
    <footer className="machine-media-footer"><ImageZoomControls zoom={zoom} />
      {items.length > 1 && <div className="machine-media-controls"><button type="button" className="btn small" aria-label={t('Previous photo')} onClick={() => step(-1)}>‹</button><span role="status">{index + 1} / {items.length}</span><button type="button" className="btn small" aria-label={t('Next photo')} onClick={() => step(1)}>›</button></div>}
      {current?.src && <a className="btn small" href={current.src} target="_blank" rel="noopener noreferrer">{t('Open original')}</a>}
    </footer>
  </dialog>, document.body);
}
export function ImagePreview({ src, alt, children }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="image-preview-trigger" aria-label={t('Enlarge image') + (alt ? ' · ' + alt : '')} onClick={event => { event.stopPropagation(); setOpen(true); }}>{children}</button>{open && <ImageViewer items={[{ src, alt }]} onClose={() => setOpen(false)} />}</>;
}
