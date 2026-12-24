import { useEffect, useState } from 'react';

export default function MachinePhotoPreview({ job, busy, onRetry, onRemove }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const preview = URL.createObjectURL(job.file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [job.file]);
  return <div className="machine-photo-preview">
    <div className="photo">{url && <img src={url} alt={job.file.name} loading="lazy" decoding="async" />}<span className="machine-photo-upload-state" role="status">{job.status === 'queued' ? 'Ready to upload' : job.status === 'failed' ? 'Upload failed' : job.status === 'preparing' ? 'Preparing…' : 'Uploading…'}</span></div>
    {job.status === 'failed' && <>
      <p className="machine-photo-upload-error" role="alert"><span data-no-translate>{job.file.name}</span><br />{job.error}</p>
      <div className="machine-photo-retry-actions">
        <button type="button" disabled={busy} onClick={onRetry}>Retry</button>
        <button type="button" disabled={busy} onClick={onRemove}>Remove</button>
      </div>
    </>}
    {job.status === 'queued' && <div className="machine-photo-retry-actions"><button type="button" disabled={busy} onClick={onRemove}>Remove</button></div>}
  </div>;
}
