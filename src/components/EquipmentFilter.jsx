import { useId, useLayoutEffect, useRef, useState } from 'react';
import { t, useLang } from '../lib/i18n.js';

export default function EquipmentFilter({ id, label, title, allLabel, searchLabel, emptyLabel, options, value, onChange, getOptionLabel = option => option, disabled, errorId, action, multiple = false, children }) {
  useLang();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selection, setSelection] = useState([]);
  const dialog = useRef(null);
  const trigger = useRef(null);
  const searchInput = useRef(null);
  const titleId = useId();
  const query = search.trim().toLocaleLowerCase();
  const matches = options.filter(option => {
    const label = getOptionLabel(option);
    return `${label} ${t(label)}`.toLocaleLowerCase().includes(query);
  });
  const close = () => { setOpen(false); setSearch(''); };
  const choose = option => {
    if (multiple) {
      setSelection(current => current.includes(option) ? current.filter(item => item !== option) : [...current, option]);
      return;
    }
    onChange(option);
    close();
  };
  const selected = option => multiple ? selection.includes(option) : option === value;
  const summary = multiple ? value.map(option => t(getOptionLabel(option))).join(', ') : value ? t(getOptionLabel(value)) : '';

  useLayoutEffect(() => {
    if (!open) return undefined;
    const element = dialog.current;
    const viewport = window.visualViewport;
    const previousOverflow = document.body.style.overflow;
    let frame = null;
    const updateViewport = () => {
      frame = null;
      if (!viewport) return;
      const layoutHeight = window.innerHeight;
      element.style.setProperty('--filter-viewport-top', `${Math.max(0, viewport.offsetTop)}px`);
      element.style.setProperty('--filter-viewport-bottom', `${Math.max(0, layoutHeight - viewport.height - viewport.offsetTop)}px`);
      element.style.setProperty('--filter-viewport-height', `${viewport.height}px`);
    };
    const scheduleUpdate = () => {
      if (frame === null) frame = window.requestAnimationFrame(updateViewport);
    };
    // Mobile keyboards can shrink and pan the visual viewport while the layout stays fixed.
    updateViewport();
    viewport?.addEventListener('resize', scheduleUpdate);
    viewport?.addEventListener('scroll', scheduleUpdate);
    window.addEventListener('resize', scheduleUpdate);
    element.showModal();
    document.body.style.overflow = 'hidden';
    searchInput.current?.focus({ preventScroll: true });
    return () => {
      viewport?.removeEventListener('resize', scheduleUpdate);
      viewport?.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      if (frame !== null) window.cancelAnimationFrame(frame);
      element.close();
      document.body.style.overflow = previousOverflow;
      trigger.current?.focus({ preventScroll: true });
    };
  }, [open]);

  const moveFocus = event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (event.key === 'Enter' && event.target === searchInput.current) { event.preventDefault(); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    if (event.target === searchInput.current && !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const buttons = [...dialog.current.querySelectorAll('[role="option"]')];
    if (!buttons.length) return;
    const current = buttons.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : event.key === 'ArrowDown' ? (current + 1) % buttons.length : current < 0 ? buttons.length - 1 : (current - 1 + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next].focus();
  };

  return <div className="equipment-filter-location">
    <label htmlFor={id}>{t(label)}</label>
    <button ref={trigger} id={id} className="machine-owner-trigger" type="button" aria-haspopup="dialog"
      aria-expanded={open} aria-controls={`${id}-picker`} aria-invalid={errorId ? true : undefined}
      aria-describedby={errorId} disabled={disabled} onClick={() => {
        if (multiple) setSelection(value);
        setOpen(true);
      }}>
      <span>{summary || t(allLabel || title)}</span>
      <svg className="machine-owner-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    <dialog ref={dialog} id={`${id}-picker`} className="equipment-filter-dialog" aria-labelledby={titleId}
      onCancel={close} onKeyDown={moveFocus} onClick={event => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
      }}>
      <div className="equipment-filter-handle" aria-hidden="true" />
      <header className="equipment-filter-heading">
        <h2 id={titleId}>{t(title)}</h2>
        <button type="button" className="equipment-filter-close" aria-label={t('Close')} onClick={close}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
        </button>
      </header>
      <div className="equipment-filter-search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>
        <input ref={searchInput} type="search" aria-label={t(searchLabel)} placeholder={t(searchLabel)}
          value={search} onChange={event => setSearch(event.target.value)} autoComplete="off" />
      </div>
      <div className="equipment-filter-options" role="listbox" aria-label={t(label)} aria-multiselectable={multiple || undefined}>
        {(open ? (allLabel && !multiple ? ['', ...matches] : matches) : []).map(option => <button key={option} type="button" role="option" aria-selected={selected(option)}
          className="equipment-filter-option" onClick={() => choose(option)}>
          <span>{t(option ? getOptionLabel(option) : allLabel)}</span>
          {selected(option) && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>}
        </button>)}
        {!matches.length && <p className="equipment-filter-empty" role="status">{t(emptyLabel)}</p>}
      </div>
      {multiple && <button type="button" className="btn primary block equipment-filter-apply" onClick={() => {
        onChange(options.filter(option => selection.includes(option)));
        close();
      }}>{t('Apply ({count})').replace('{count}', selection.length)}</button>}
      {action && <button type="button" className="equipment-filter-action" onClick={() => {
        close();
        action.onClick();
      }}>{action.label}</button>}
    </dialog>
    {children}
  </div>;
}
