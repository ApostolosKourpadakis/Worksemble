/* Turns a chosen image into a small square JPEG data URL that fits in the profile document.
 * Cloud Storage requires a paid Firebase plan, so pictures are resized in the browser instead.
 */
import { MAX_PHOTO_LENGTH } from './profile-model.ts';
import { tr } from '../i18n/i18n.ts';

const SIZE = 192;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

export async function photoToDataUrl(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error(tr('Choose a JPG, PNG or WebP picture.'));
  if (file.size > MAX_FILE_BYTES) throw new Error(tr('Choose a picture smaller than 15 MB.'));
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(tr('That picture could not be read. Try another file.'));
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error(tr('This browser cannot process pictures.'));
  const side = Math.min(bitmap.width, bitmap.height);
  context.fillStyle = '#FFFFFF'; // JPEG has no transparency
  context.fillRect(0, 0, SIZE, SIZE);
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bitmap.close();
  for (const quality of [0.85, 0.7, 0.5]) {
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length <= MAX_PHOTO_LENGTH) return url;
  }
  throw new Error(tr('That picture is too detailed to store. Try another file.'));
}
