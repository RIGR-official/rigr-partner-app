// Machine photos only. Ownership and KYC documents must not pass through here.
export async function prepareMachinePhoto(file) {
  if (!/^image\/(jpeg|png|webp|avif|heic|heif)$/i.test(file.type) || file.size <= 256 * 1024) return file;
  let image;
  let canvas;
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, 2560 / Math.max(image.width, image.height));
    canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return file;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const photo = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    // Never replace an existing photo with a larger or empty re-encoding.
    return photo?.size && photo.size < file.size ? photo : file;
  } catch {
    // Unsupported formats/devices keep the original; never upload a blank image.
    return file;
  } finally {
    image?.close();
    if (canvas) { canvas.width = 0; canvas.height = 0; }
  }
}
