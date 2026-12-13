import { addMark, free, heap, malloc, readViewMatrix, writeMatrix, type Bounds, type Engine } from './engine.ts';
import { boundsOf, checkRect, ITEM_MARKS, matrixFor, type ItemContext, type ViewRect } from './item.ts';

// PDFium's names for how the pixels of a bitmap are laid out.
const BITMAP_BGR = 2;
const BITMAP_BGRA = 4;

/** The most pixels a picture may have, across and in all. */
export const MAX_IMAGE_SIDE_PIXELS = 10_000;
export const MAX_IMAGE_PIXELS = 40_000_000;

/**
 * A picture to put on a page: a whole JPEG file, kept as it is, or bare
 * pixels as red, green, blue and alpha, row by row from the top.
 */
export type ImageSource =
  | { kind: 'jpeg'; bytes: Uint8Array }
  | { kind: 'pixels'; rgba: Uint8Array | Uint8ClampedArray; width: number; height: number };

/** Thrown when a file handed over as a picture cannot be read as one. */
export class UnreadableImageError extends Error {
  constructor(message = 'The image could not be read') {
    super(message);
    this.name = 'UnreadableImageError';
  }
}

function checkPixelSize(width: number, height: number): void {
  const whole = Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0;
  if (!whole) throw new UnreadableImageError();
  if (width > MAX_IMAGE_SIDE_PIXELS || height > MAX_IMAGE_SIDE_PIXELS || width * height > MAX_IMAGE_PIXELS) {
    throw new UnreadableImageError('The image is too large');
  }
}

/**
 * Reads the size of the picture in a JPEG file, in pixels, or returns
 * undefined if the file is not a whole JPEG. PDFium takes a JPEG on trust, so
 * a file that was cut short would otherwise go into the PDF as a broken picture.
 */
export function readJpegSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  // A JPEG opens with one marker and closes with another.
  const length = bytes.length;
  if (length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
  if (bytes[length - 2] !== 0xff || bytes[length - 1] !== 0xd9) return undefined;

  // In between come segments, each a marker and then its own length.
  let size: { width: number; height: number } | undefined;
  let offset = 2;
  while (offset + 4 <= length) {
    if (bytes[offset] !== 0xff) return undefined;
    const marker = bytes[offset + 1];
    // A marker may be padded with extra 0xff bytes.
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    const segmentLength = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segmentLength < 2 || offset + 2 + segmentLength > length) return undefined;
    // The segment that starts the picture's data: by now its size must have been given.
    if (marker === 0xda) return size;
    // The segments that describe the picture's frame, as opposed to its tables.
    const describesFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (describesFrame) {
      if (segmentLength < 7) return undefined;
      size = {
        height: (bytes[offset + 5] << 8) | bytes[offset + 6],
        width: (bytes[offset + 7] << 8) | bytes[offset + 8],
      };
    }
    offset += 2 + segmentLength;
  }
  return undefined;
}

/** Hands a JPEG file to a new picture object. The file is stored in the PDF as it is, with no loss. */
function loadJpeg(engine: Engine, object: number, bytes: Uint8Array): void {
  const size = readJpegSize(bytes);
  if (!size) throw new UnreadableImageError();
  checkPixelSize(size.width, size.height);

  const data = malloc(engine, bytes.length);
  heap(engine).HEAPU8.set(bytes, data);
  // PDFium asks for the file a block at a time, through a function it is given.
  const readBlock = engine.pdfium.addFunction((_param: number, position: number, buffer: number, size: number) => {
    if (position + size > bytes.length) return 0;
    heap(engine).HEAPU8.copyWithin(buffer, data + position, data + position + size);
    return 1;
  }, 'iiiii');
  // The file as PDFium wants it described: its length, the function, and a value passed back to the function.
  const access = malloc(engine, 12);
  try {
    const words = heap(engine).HEAPU32;
    words[access >> 2] = bytes.length;
    words[(access >> 2) + 1] = readBlock;
    words[(access >> 2) + 2] = 0;
    if (!engine.FPDFImageObj_LoadJpegFileInline(0, 0, object, access)) throw new UnreadableImageError();
  } finally {
    free(engine, access);
    engine.pdfium.removeFunction(readBlock);
    free(engine, data);
  }
}

/** Hands bare pixels to a new picture object. They are stored in the PDF without loss. */
function loadPixels(
  engine: Engine,
  object: number,
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): void {
  checkPixelSize(width, height);
  if (rgba.length !== width * height * 4) throw new UnreadableImageError();

  // See-through pixels cost a second image inside the PDF, so it is only made when there are some.
  let seeThrough = false;
  for (let offset = 3; offset < rgba.length; offset += 4) {
    if (rgba[offset] !== 255) {
      seeThrough = true;
      break;
    }
  }
  const bytesPerPixel = seeThrough ? 4 : 3;
  // Each row of a bitmap takes a whole number of four-byte words.
  const rowBytes = (width * bytesPerPixel + 3) & ~3;
  const bitmap = engine.FPDFBitmap_CreateEx(width, height, seeThrough ? BITMAP_BGRA : BITMAP_BGR, 0, rowBytes);
  if (!bitmap) throw new Error('Out of memory reading the image');
  try {
    const buffer = engine.FPDFBitmap_GetBuffer(bitmap);
    const stride = engine.FPDFBitmap_GetStride(bitmap);
    const memory = heap(engine).HEAPU8;
    for (let row = 0; row < height; row++) {
      let from = row * width * 4;
      let to = buffer + row * stride;
      for (let column = 0; column < width; column++) {
        // PDFium keeps blue first, where the pixels handed over have red first.
        memory[to] = rgba[from + 2];
        memory[to + 1] = rgba[from + 1];
        memory[to + 2] = rgba[from];
        if (seeThrough) memory[to + 3] = rgba[from + 3];
        from += 4;
        to += bytesPerPixel;
      }
    }
    if (!engine.FPDFImageObj_SetBitmap(0, 0, object, bitmap)) throw new UnreadableImageError();
  } finally {
    engine.FPDFBitmap_Destroy(bitmap);
  }
}

/**
 * Puts a picture on a page, on top of what is already there, filling the
 * rectangle given. It is drawn upright as the reader sees the page, even on a
 * page stored sideways. Returns the part of the page the picture covers.
 */
export function placeImage(context: ItemContext, source: ImageSource, rect: ViewRect): Bounds {
  const { engine, doc, page, viewWidth, viewHeight } = context;
  checkRect(context, 'image', rect);

  const object = engine.FPDFPageObj_NewImageObj(doc);
  if (!object) throw new Error('The image could not be created');
  const matrix = matrixFor(readViewMatrix(engine, page, viewWidth, viewHeight), rect);
  try {
    if (source.kind === 'jpeg') loadJpeg(engine, object, source.bytes);
    else loadPixels(engine, object, source.rgba, source.width, source.height);
    // Labelled as the editor's own, so it can be told from the pictures the PDF came with.
    if (!writeMatrix(engine, object, matrix) || !addMark(engine, object, ITEM_MARKS.image)) {
      throw new Error('The image could not be created');
    }
  } catch (error) {
    engine.FPDFPageObj_Destroy(object);
    throw error;
  }
  engine.FPDFPage_InsertObject(page, object);
  return boundsOf(matrix);
}
