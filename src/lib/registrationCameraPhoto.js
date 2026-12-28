export async function prepareRegistrationCameraPhoto(file, maximumBytes, { forceJpeg = false } = {}) {
  const acceptedImage = forceJpeg ? /^image\/jpeg$/i : /^image\/(jpeg|png|webp)$/i;
  if (file.size <= maximumBytes && acceptedImage.test(file.type)) return file;

  let image;
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Could not read the camera photo. Retake it or choose a file from your device.');
  }
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return file;
    const longestEdge = Math.max(image.width, image.height);
    for (const limit of [2200, 1800, 1500, 1200]) {
      const scale = Math.min(1, limit / longestEdge);
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .88));
      if (blob?.size && blob.size <= maximumBytes) {
        return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' });
      }
    }
    return file;
  } finally {
    image.close();
  }
}
