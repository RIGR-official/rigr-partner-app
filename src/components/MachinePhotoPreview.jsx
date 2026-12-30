import { ImagePreview } from './ImageViewer.jsx';
import { useEffect, useState } from 'react';

export default function MachinePhotoPreview({ job, busy, onRetry, onRemove }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const preview = URL.createObjectURL(job.file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [job.file]);
  return <div className="machine-photo-preview">
    <div className="photo">
      {url && <ImagePreview src={url} alt={job.file.name}><img src={url} alt={job.file.name} loading="lazy" decoding="async" /></ImagePreview>}
      {['queued', 'failed'].includes(job.status) && <button type="button" className="x" aria-label="Remove selected photo" disabled={busy} onClick={onRemove}><svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m5 5 10 10M5 15 15 5" /></svg></button>}
      <span className="machine-photo-upload-state" role="status">{job.status === 'queued' ? 'Waiting to upload' : job.status === 'failed' ? 'Upload failed' : job.status === 'preparing' ? 'Preparing…' : 'Uploading…'}</span>
    </div>
    {job.status === 'failed' && <>
      <p className="machine-photo-upload-error" role="alert"><span data-no-translate>{job.file.name}</span><br />{job.error}</p>
      <div className="machine-photo-retry-actions">
        <button type="button" disabled={busy} onClick={onRetry}>Retry</button>
      </div>
    </>}
  </div>;
}
