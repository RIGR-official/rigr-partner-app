export default function UploadFeedback({ tone = 'success', children, filename, onRetry, busy }) {
  return <div className={`upload-feedback is-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {tone === 'success' ? <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></> :
        tone === 'pending' ? <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></> :
          <><circle cx="12" cy="12" r="9" /><path d="M12 7v6M12 17h.01" /></>}
    </svg>
    <div className="upload-feedback-copy">
      {filename && <span className="upload-feedback-filename" data-no-translate>{filename}</span>}
      <span>{children}</span>
      {onRetry && <button type="button" disabled={busy} onClick={onRetry}>Retry</button>}
    </div>
  </div>;
}
