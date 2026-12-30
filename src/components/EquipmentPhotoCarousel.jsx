import ImageViewer from './ImageViewer.jsx';
import { db } from '../lib/db.js';
import { useEffect, useRef, useState } from 'react';
import { t, useLang } from '../lib/i18n.js';

export default function EquipmentPhotoCarousel({ photos, name, renderPhoto, onOpen, children }) {
  useLang();
  const [active, setActive] = useState(0);
  const [enlarged, setEnlarged] = useState(null);
  const track = useRef(null);
  const activeIndex = useRef(0);
  const activePath = useRef(null);
  const keys = photos.map(photo => photo.id || photo.path).join('|');
  const count = photos.length;
  const shown = Math.min(active, Math.max(0, count - 1));

  useEffect(() => {
    const previous = photos.findIndex(photo => photo.path === activePath.current);
    const next = previous >= 0 ? previous : Math.min(activeIndex.current, Math.max(0, photos.length - 1));
    activeIndex.current = next;
    activePath.current = photos[next]?.path;
    setActive(next);
    track.current?.scrollTo({ left: track.current.clientWidth * next, behavior: 'auto' });
  }, [keys]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const element = track.current;
    const observer = new ResizeObserver(() => element.scrollTo({ left: element.clientWidth * activeIndex.current, behavior: 'auto' }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const go = next => {
    const index = Math.max(0, Math.min(count - 1, next));
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.current?.scrollTo({ left: index * track.current.clientWidth, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  return <div className="eq-thumb equipment-photo-carousel" role="group" aria-roledescription="carousel" aria-label={`${name} · ${t('Photos')}`}>
    <div ref={track} className="equipment-photo-track" onScroll={event => {
      const element = event.currentTarget;
      if (!element.clientWidth) return;
      const index = Math.min(Math.max(0, count - 1), Math.max(0, Math.round(element.scrollLeft / element.clientWidth)));
      activeIndex.current = index;
      activePath.current = photos[index]?.path;
      setActive(index);
    }} onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      event.stopPropagation();
      go(shown + (event.key === 'ArrowRight' ? 1 : -1));
    }}>
      {count ? photos.map((photo, index) => <button type="button" key={photo.id || photo.path} className="equipment-photo-slide"
        tabIndex={index === shown ? 0 : -1} aria-label={`${t('View machine')} · ${name} · ${index + 1} / ${count}`}
        onClick={onOpen}>
        {Math.abs(index - shown) <= 1 ? renderPhoto(photo) : <div className="ph-img" />}
      </button>) : <button type="button" className="equipment-photo-slide" aria-label={`${t('View machine')} · ${name}`} onClick={onOpen}><div className="ph-img" /></button>}
    </div>
    {children}
    {count > 0 && <button type="button" className="equipment-photo-enlarge" aria-label={t('Enlarge image')} onClick={event => { event.stopPropagation(); setEnlarged(shown); }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M7 10h6M10 7v6"/></svg></button>}
    {enlarged !== null && <ImageViewer items={photos.map(photo => ({ ...photo, alt: name }))} initialIndex={enlarged} resolveUrl={photo => db.url('machine-photos', photo.path)} onClose={() => setEnlarged(null)} />}
    {count > 1 && <>
      <button type="button" className="equipment-photo-arrow is-previous" aria-label={t('Previous photo')} disabled={shown === 0} onClick={() => go(shown - 1)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
      </button>
      <button type="button" className="equipment-photo-arrow is-next" aria-label={t('Next photo')} disabled={shown === count - 1} onClick={() => go(shown + 1)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
      </button>
      <span className="equipment-photo-count" aria-live="polite" aria-atomic="true"><span data-no-translate>{shown + 1} / {count}</span></span>
    </>}
  </div>;
}
