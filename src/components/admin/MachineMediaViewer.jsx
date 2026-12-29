import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../../lib/db.js';
import { t, useLang } from '../../lib/i18n.js';

function Arrow({ back = false }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d={back ? 'm15 5-7 7 7 7' : 'm9 5 7 7-7 7'} /></svg>;
}

// Original links are authorized by the same doc-url endpoint as the staff preview.
export default function MachineMediaViewer({ items, initialId, gallery = false, bucket = 'machine-photos', galleryTitle = 'Machine photos', thumbnailRoot, onClose }) {
  useLang();
  const [selection, setSelection] = useState({ id: initialId, revision: 0 });
  const [retry, setRetry] = useState(0);
  const [source, setSource] = useState(null);
  const [displayed, setDisplayed] = useState(null);
  const dialog = useRef(null);
  const start = useRef(null);
  const cache = useRef(new Map());
  const index = Math.max(0, items.findIndex(item => item.id === selection.id));
  const item = items[index];
  const isImage = gallery || /\.(jpe?g|png|webp|gif|avif|heic|heif)(?:[?#]|$)/i.test(item?.original_name || item?.path || '');
  const title = gallery ? t(galleryTitle) : t(item?.label || 'Uploaded document');
  const step = delta => {
    if (items.length < 2) return;
    setSelection(previous => {
      const currentIndex = Math.max(0, items.findIndex(entry => entry.id === previous.id));
      return { id: items[(currentIndex + delta + items.length) % items.length].id, revision: previous.revision + 1 };
    });
  };
  const requestKey = JSON.stringify([bucket, item?.path, selection.revision, retry]);
  const current = source?.key === requestKey ? source : null;
  const url = current?.url;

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
    const load = async () => {
      try {
        const key = JSON.stringify([bucket, item.path]);
        const cached = cache.current.get(key);
        let url = cached?.expiresAt > Date.now() ? cached.url : null;
        if (!url) {
          const result = await db.callFn('doc-url', { bucket, path: item.path });
          if (!result?.url) throw new Error(t('The server did not return a document link.'));
          url = result.url;
          cache.current.set(key, { url, expiresAt: Date.now() + 45_000 });
        }
        if (!current) return;
        // Reuse an already loaded machine original only after doc-url authorizes this view.
        const thumbnails = bucket === 'machine-photos' && gallery ? thumbnailRoot?.current : null;
        const button = Array.from(thumbnails?.querySelectorAll('[data-photo-path]') || [])
          .find(entry => entry.dataset.photoPath === item.path);
        const thumbnail = button?.querySelector('img');
        const imageUrl = thumbnail?.complete && thumbnail.naturalWidth ? thumbnail.currentSrc || url : url;
        setSource({ key: requestKey, url, imageUrl });
      } catch (error) {
        if (current) setSource({ key: requestKey, error: error.message || t('Could not open the document.') });
      }
    };
    void load();
    return () => { current = false; };
  }, [requestKey]); // Ignore responses after changing files or closing.
  const reload = () => {
    if (item) cache.current.delete(JSON.stringify([bucket, item.path]));
    setSource(null);
    setRetry(value => value + 1);
  };
  const label = gallery ? (item?.label ? t(item.label) : t(galleryTitle === 'Machine photos' ? 'Machine photo' : 'Photo')) + ' ' + (index + 1) : title;
  const nextImage = isImage && current?.imageUrl && !current.error ? { key: requestKey, src: current.imageUrl, label } : null;
  const pendingImage = nextImage && (displayed?.key !== nextImage.key || displayed.src !== nextImage.src);
  const previousImage = gallery && !current?.error && displayed && (!nextImage || pendingImage) ? displayed : null;
  const frames = [previousImage, nextImage].filter(Boolean);
  const isLoading = !current?.error && (!url || pendingImage);
  return createPortal(<dialog ref={dialog} className="machine-media-modal" aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => {
    if (!gallery || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault(); step(event.key === 'ArrowRight' ? 1 : -1);
  }}>
    <header className="machine-media-heading"><h2>{title}</h2><button type="button" className="btn small" onClick={onClose} aria-label={t('Close')} autoFocus><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></header>
    <div className="machine-media-stage" onTouchStart={event => { const touch = event.touches[0]; start.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null; }} onTouchMove={event => { if (event.touches.length !== 1) start.current = null; }} onTouchCancel={() => { start.current = null; }} onTouchEnd={event => {
      const touch = event.changedTouches[0], from = start.current; start.current = null;
      if (!gallery || !from || !touch) return;
      const x = touch.clientX - from.x, y = touch.clientY - from.y;
      if (Math.abs(x) > 50 && Math.abs(x) > Math.abs(y) * 1.3) step(x < 0 ? 1 : -1);
    }}>
      {frames.map(frame => {
        const previous = frame === previousImage;
        return <img key={JSON.stringify([frame.key, frame.src])}
          className={'machine-media-image' + (!previous && pendingImage ? ' is-pending' : '')}
          src={frame.src} alt={previous ? '' : frame.label} aria-hidden={previous || Boolean(pendingImage) || undefined}
          onLoad={previous ? undefined : () => setDisplayed(frame)}
          onError={previous ? undefined : () => setSource(value => value?.key !== frame.key || value.imageUrl !== frame.src ? value
            : value.imageUrl !== value.url ? { ...value, imageUrl: value.url }
            : { ...value, error: t('Could not display this image. Try again or open the original.') })} />;
      })}
      {current?.error && <div className="machine-media-feedback" role="alert"><p>{current.error}</p><button type="button" className="btn" onClick={reload}>{t('Retry')}</button></div>}
      {isLoading && <p className={'machine-media-loading' + (previousImage ? ' is-overlay' : '')} role="status">{t('Preparing document…')}</p>}
      {!isImage && url && !current?.error && <iframe key={requestKey} src={url} title={title} />}
    </div>
    <footer className="machine-media-footer">
      {gallery && <div className="machine-media-controls"><button type="button" className="btn small" disabled={items.length < 2} aria-label={t('Previous photo')} onClick={() => step(-1)}><Arrow back /></button><span role="status" aria-live="polite">{index + 1} / {items.length}</span><button type="button" className="btn small" disabled={items.length < 2} aria-label={t('Next photo')} onClick={() => step(1)}><Arrow /></button></div>}
      {url && <a className="btn small" href={url} target="_blank" rel="noopener noreferrer">{t('Open original')}</a>}
      {!isImage && url && <p className="small muted">{t('If the preview is unavailable, open the original.')}</p>}
    </footer>
  </dialog>, document.body);
}
