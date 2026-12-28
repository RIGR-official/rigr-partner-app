import { useId, useRef } from 'react';
import { t, useLang } from '../lib/i18n.js';
import { OwnershipIcon } from './OwnershipProof.jsx';

function CameraIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 5 2-2h4l2 2h4v15H4V5z" /><circle cx="12" cy="12" r="4" /></svg>;
}

export default function MachinePhotoPicker({ disabled, onFiles }) {
  useLang();
  const dialog = useRef(null);
  const deviceInput = useRef(null);
  const cameraInput = useRef(null);
  const id = useId();
  const select = (event) => {
    const files = [...event.currentTarget.files];
    event.currentTarget.value = '';
    if (files.length) onFiles(files);
  };
  const close = () => dialog.current.close();
  const openInput = (input) => {
    close();
    input.current.click();
  };
  return <div className="machine-photo-picker">
    <button type="button" className="machine-photo-action" aria-haspopup="dialog" disabled={disabled} onClick={() => {
      if (window.matchMedia('(any-pointer: coarse)').matches) dialog.current.showModal();
      else deviceInput.current.click();
    }}><CameraIcon /><span>{t('Add photos')}</span></button>
    <input ref={deviceInput} hidden type="file" accept="image/*" multiple aria-label={t('Choose from device')} disabled={disabled} onChange={select} />
    <input ref={cameraInput} hidden type="file" accept="image/*" capture="environment" aria-label={t('Take photo')} disabled={disabled} onChange={select} />
    <dialog ref={dialog} className="equipment-filter-dialog machine-photo-sources" aria-labelledby={id}
      onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }} onClick={event => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
      }}>
      <div className="equipment-filter-handle" aria-hidden="true" />
      <header className="equipment-filter-heading">
        <h2 id={id}>{t('Add photos')}</h2>
        <button type="button" className="equipment-filter-close" aria-label={t('Close')} onClick={close}><OwnershipIcon kind="close" /></button>
      </header>
      <button type="button" className="machine-photo-source" disabled={disabled} onClick={() => openInput(deviceInput)}>
        <OwnershipIcon kind="upload" />{t('Choose from device')}
      </button>
      <button type="button" className="machine-photo-source" disabled={disabled} onClick={() => openInput(cameraInput)}>
        <CameraIcon />{t('Take photo')}
      </button>
    </dialog>
  </div>;
}
