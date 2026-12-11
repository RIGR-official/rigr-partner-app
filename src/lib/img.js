// Shrinks a phone photo before upload: max 1600px on the long side, JPEG ~0.8. Drawing to a canvas also strips
// location data (EXIF), so photos never carry the owner's GPS position.
export async function compressImage(file, max = 1600, quality = 0.8) {
  if (!file.type.startsWith('image/')) return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  try {
    canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
  } finally {
    bmp.close();
  }
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
  return blob || file;
}
