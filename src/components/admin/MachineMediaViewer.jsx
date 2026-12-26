import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../../lib/db.js';
import { t, useLang } from '../../lib/i18n.js';

function Arrow({ back = false }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d={back ? 'm15 5-7 7 7 7' : 'm9 5 7 7-7 7'} /></svg>;
}

// Original links are authorized by the same doc-url endpoint as the staff preview.
export default function MachineMediaViewer({ items, initialId, gallery = false, onClose }) {
  useLang();
  const [selectedId, setSelectedId] = useState(initialId);
  const [retry, setRetry] = useState(0);
  const [source, setSource] = useState({ loading: true });
  const dialog = useRef(null);
  const start = useRef(null);
  const cache = useRef(new Map());
  const index = Math.max(0, items.findIndex(item => item.id === selectedId));
  const item = items[index];
  const isImage = gallery || /\.(jpe?g|png|webp|gif|avif|heic|heif)(?:[?#]|$)/i.test(item?.original_name || item?.path || '');
  const title = gallery ? t('Machine photos') : t(item?.label || 'Uploaded document');
  const step = delta => { if (items.length > 1) setSelectedId(items[(index + delta + items.length) % items.length].id); };

  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.showModal();
    return () => { document.body.style.overflow = overflow; if (previous?.isConnected) previous.focus(); };
  }, []);
  useEffect(() => {
    let current = true;
    if (!item) { onClose(); return; }
    setSource({ loading: true });
    const load = async () => {
      try {
        let url = cache.current.get(item.path);
        if (!url) {
          const result = await db.callFn('doc-url', { bucket: 'machine-photos', path: item.path });
          if (!result?.url) throw new Error(t('The server did not return a document link.'));
          url = result.url;
          cache.current.set(item.path, url);
        }
        if (current) setSource({ url, path: item.path });
      } catch (error) { if (current) setSource({ error: error.message || t('Could not open the document.') }); }
    };
    void load();
    return () => { current = false; };
  }, [item?.id, item?.path, retry]); // Ignore responses after changing files or closing.
  const reload = () => { if (item) cache.current.delete(item.path); setRetry(value => value + 1); };
  const url = source.path === item?.path ? source.url : null;
  return createPortal(<dialog ref={dialog} className="machine-media-modal" aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => {
    if (!gallery || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault(); step(event.key === 'ArrowRight' ? 1 : -1);
  }}>
    <header className="machine-media-heading"><h2>{title}</h2><button type="button" className="btn small" onClick={onClose} aria-label={t('Close')} autoFocus><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></header>
    <div className="machine-media-stage" onTouchStart={event => { const touch = event.touches[0]; start.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null; }} onTouchMove={event => { if (event.touches.length !== 1) start.current = null; }} onTouchEnd={event => {
      const touch = event.changedTouches[0], from = start.current; start.current = null;
      if (!gallery || !from || !touch) return;
      const x = touch.clientX - from.x, y = touch.clientY - from.y;
      if (Math.abs(x) > 50 && Math.abs(x) > Math.abs(y) * 1.3) step(x < 0 ? 1 : -1);
    }}>
      {source.error ? <div className="machine-media-feedback" role="alert"><p>{source.error}</p><button type="button" className="btn" onClick={reload}>{t('Retry')}</button></div> : !url ? <p role="status">{t('Preparing document…')}</p> : isImage ? <img key={item.path} src={url} alt={gallery ? t('Machine photo') + ' ' + (index + 1) : title} onError={() => setSource({ error: t('Could not display this image. Try again or open the original.') })} /> : <iframe key={item.path} src={url} title={title} />}
    </div>
    <footer className="machine-media-footer">
      {gallery && <div className="machine-media-controls"><button type="button" className="btn small" disabled={items.length < 2} aria-label={t('Previous photo')} onClick={() => step(-1)}><Arrow back /></button><span role="status" aria-live="polite">{index + 1} / {items.length}</span><button type="button" className="btn small" disabled={items.length < 2} aria-label={t('Next photo')} onClick={() => step(1)}><Arrow /></button></div>}
      {url && <a className="btn small" href={url} target="_blank" rel="noopener noreferrer">{t('Open original')}</a>}
      {!isImage && url && <p className="small muted">{t('If the preview is unavailable, open the original.')}</p>}
    </footer>
  </dialog>, document.body);
}
