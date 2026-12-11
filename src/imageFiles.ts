import type { ImagePayload } from './pdf/protocol.ts';

/** The kinds of picture file offered when choosing one. */
export const IMAGE_FILE_TYPES = 'image/png,image/jpeg,image/webp,image/gif';

/** The longest side a picture is stored with, in pixels: enough to fill a printed page sharply. */
const MAX_SIDE = 2400;
/** How closely a photo is kept when it is packed as a JPEG, from 0 to 1. */
const JPEG_QUALITY = 0.92;
/** A CSS pixel is 1/96 of an inch and a PDF point 1/72, so a picture is this many points per pixel at its own size. */
const POINTS_PER_PIXEL = 72 / 96;

// The kinds of file that hold photos, packed in a way that loses a little detail.
const PHOTO_TYPES = new Set(['image/jpeg', 'image/webp', 'image/avif']);

/** A picture read from a file and made ready to go into a PDF. */
export interface PreparedImage {
  /** The picture's data, as the PDF worker takes it. */
  payload: ImagePayload;
  /** The size the picture has on a page before it is resized, in PDF points. */
  width: number;
  height: number;
  /** An address the picture can be shown from while it is on its way. It must be revoked when done with. */
  url: string;
}

/** True if a file says it is a picture. */
export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/');
}

function hasSeeThroughPixels(pixels: Uint8ClampedArray): boolean {
  for (let offset = 3; offset < pixels.length; offset += 4) {
    if (pixels[offset] !== 255) return true;
  }
  return false;
}

/**
 * Reads a picture file. A very large picture is scaled down. A photo is kept
 * as a JPEG, which is small; anything else, such as a screenshot, a logo or a
 * signature, is kept exactly, with its see-through parts.
 * Throws if the file cannot be read as a picture.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  // A photo taken with the camera turned is read the right way up.
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('The image could not be read');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    let payload: ImagePayload | undefined;
    if (PHOTO_TYPES.has(file.type) && !hasSeeThroughPixels(pixels.data)) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
      if (blob) payload = { kind: 'jpeg', bytes: await blob.arrayBuffer() };
    }
    payload ??= { kind: 'pixels', rgba: pixels.data.buffer as ArrayBuffer, width: canvas.width, height: canvas.height };

    return {
      payload,
      width: bitmap.width * POINTS_PER_PIXEL,
      height: bitmap.height * POINTS_PER_PIXEL,
      url: URL.createObjectURL(file),
    };
  } finally {
    bitmap.close();
  }
}

/** A picture on its way to a page. */
export interface IncomingImage {
  /** Different for every picture sent, and never zero. */
  id: number;
  pageIndex: number;
  image: PreparedImage;
  /** Where the middle of the picture goes, in PDF points from the page's top-left corner. */
  centre: { x: number; y: number };
}
