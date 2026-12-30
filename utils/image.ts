import { REFERENCE_SIZE } from '../services/api';

/** A small square copy of a picture, used as the reference for a face. */
export async function toReference(dataUrl: string): Promise<string> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = REFERENCE_SIZE;
  canvas.getContext('2d')!.drawImage(
    image,
    (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side,
    0, 0, REFERENCE_SIZE, REFERENCE_SIZE,
  );
  return canvas.toDataURL('image/jpeg', 0.92);
}

export function downloadImage(dataUrl: string, name: string) {
  const type = /^data:image\/(\w+)/.exec(dataUrl)?.[1] ?? 'png';
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${name}.${type === 'jpeg' ? 'jpg' : type}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}
