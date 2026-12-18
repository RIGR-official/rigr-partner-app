const DOCUMENT_MIME = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  png: 'image/png', webp: 'image/webp',
};

export function machineDocumentOptions(file) {
  if (!file || file.size <= 0) throw new Error('Choose a non-empty document.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Document must be under 5 MB.');
  const extension = String(file.name || '').split('.').pop().toLowerCase();
  const type = !file.type || file.type === 'application/octet-stream' ? DOCUMENT_MIME[extension] : file.type;
  if (!Object.values(DOCUMENT_MIME).includes(type)) throw new Error('Choose a PDF, JPG, PNG, or WebP document.');
  return { upsert: false, minimumBytes: 1, contentType: type };
}
