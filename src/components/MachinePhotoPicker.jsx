export default function MachinePhotoPicker({ disabled, onFiles }) {
  const select = (event) => {
    const files = [...event.currentTarget.files];
    event.currentTarget.value = '';
    if (files.length) onFiles(files);
  };
  return <div className="machine-photo-picker">
    <label className="machine-photo-action">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 5 2-2h4l2 2h4v15H4V5z" /><circle cx="12" cy="12" r="4" /></svg>
      <span>Add photos</span>
      <input className="sr" type="file" accept="image/*" multiple aria-label="Add photos" disabled={disabled} onChange={select} />
    </label>
  </div>;
}
