import { t } from '../lib/i18n.js';
export default function ImageZoomControls({ zoom }) {
  return <div className="image-zoom-controls" role="group" aria-label={t('Image zoom')}>
    <button type="button" className="btn small" aria-label={t('Zoom out')} disabled={zoom.view.scale <= 1} onClick={() => zoom.zoom(1 / 1.25)}>−</button>
    <output aria-label={t('Zoom level')} data-no-translate>{Math.round(zoom.view.scale * 100)}%</output>
    <button type="button" className="btn small" aria-label={t('Zoom in')} disabled={zoom.view.scale >= 5} onClick={() => zoom.zoom(1.25)}>+</button>
    <button type="button" className="btn small" onClick={zoom.reset}>{t('Reset zoom')}</button>
  </div>;
}
