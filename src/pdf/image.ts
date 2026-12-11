import {
  addMark,
  free,
  hasMark,
  heap,
  malloc,
  readMatrix,
  readViewMatrix,
  writeMatrix,
  type Bounds,
  type Engine,
  type Matrix,
} from './engine.ts';

const PAGE_OBJECT_IMAGE = 3;
// PDFium's names for how the pixels of a bitmap are laid out.
const BITMAP_BGR = 2;
const BITMAP_BGRA = 4;

/** The mark the editor puts on a picture it adds, so the picture is known as its own when the file is opened again. */
export const ADDED_IMAGE_MARK = 'EditPDFImage';

/** The shortest side a picture may have on the page, in PDF points. */
export const MIN_IMAGE_SIDE = 4;
/** The most pixels a picture may have, across and in all. */
export const MAX_IMAGE_SIDE_PIXELS = 10_000;
export const MAX_IMAGE_PIXELS = 40_000_000;

/** How far a picture may reach past the edge of its page and still count as on it, in PDF points. */
const EDGE_TOLERANCE = 0.5;

/**
 * A picture to put on a page: a whole JPEG file, kept as it is, or bare
 * pixels as red, green, blue and alpha, row by row from the top.
 */
export type ImageSource =
  | { kind: 'jpeg'; bytes: Uint8Array }
  | { kind: 'pixels'; rgba: Uint8Array | Uint8ClampedArray; width: number; height: number };

/** A rectangle in PDF points from the top-left corner of the page as shown, with y pointing down. */
export interface ViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImageContext {
  engine: Engine;
  doc: number;
  page: number;
  /** Size of the page as shown, in PDF points. */
  viewWidth: number;
  viewHeight: number;
}

/** A picture the editor added to a page. */
export interface AddedImage {
  handle: number;
  /** Position in the page's drawing order. */
  order: number;
  rect: ViewRect;
}

/** Thrown when a file handed over as a picture cannot be read as one. */
export class UnreadableImageError extends Error {
  constructor(message = 'The image could not be read') {
    super(message);
    this.name = 'UnreadableImageError';
  }
}

/**
 * The matrix that draws a picture upright in a rectangle of the page as
 * shown. A picture fills the square from (0, 0) to (1, 1), with its bottom
 * edge along the x axis, and the matrix carries that square onto the page.
 */
function matrixFor(view: Matrix, rect: ViewRect): Matrix {
  const [a, b, c, d, e, f] = view;
  const bottom = rect.y + rect.height;
  return [
    a * rect.width,
    b * rect.width,
    // The view's y axis points down and the picture's points up, hence the changed signs.
    -c * rect.height,
    -d * rect.height,
    a * rect.x + c * bottom + e,
    b * rect.x + d * bottom + f,
  ];
}

/** The rectangle of the page as shown that a picture fills, or undefined if it is turned, skewed or mirrored there. */
function rectOf(view: Matrix, matrix: Matrix): ViewRect | undefined {
  const [a, b, c, d, e, f] = view;
  const determinant = a * d - b * c;
  if (Math.abs(determinant) < 1e-9) return undefined;
  // From the page's own units back to the page as shown.
  const toView = (x: number, y: number) => ({
    x: (d * x - c * y) / determinant,
    y: (a * y - b * x) / determinant,
  });
  const across = toView(matrix[0], matrix[1]);
  const up = toView(matrix[2], matrix[3]);
  const corner = toView(matrix[4] - e, matrix[5] - f);

  const width = across.x;
  const height = -up.y;
  if (!(width > 0) || !(height > 0)) return undefined;
  const slack = 1e-3 * Math.max(width, height);
  if (Math.abs(across.y) > slack || Math.abs(up.x) > slack) return undefined;
  return { x: corner.x, y: corner.y - height, width, height };
}

/** The part of the page a picture with this matrix covers, in the page's own units. */
function boundsOf(matrix: Matrix): Bounds {
  const [a, b, c, d, e, f] = matrix;
  const xs = [e, e + a, e + c, e + a + c];
  const ys = [f, f + b, f + d, f + b + d];
  return { left: Math.min(...xs), bottom: Math.min(...ys), right: Math.max(...xs), top: Math.max(...ys) };
}

function checkRect(context: ImageContext, rect: ViewRect): void {
  const { x, y, width, height } = rect;
  if (![x, y, width, height].every(Number.isFinite)) throw new Error('The image has no place on the page');
  if (width < MIN_IMAGE_SIDE || height < MIN_IMAGE_SIDE) {
    throw new Error(`An image cannot be smaller than ${MIN_IMAGE_SIDE} points across`);
  }
  if (
    x < -EDGE_TOLERANCE ||
    y < -EDGE_TOLERANCE ||
    x + width > context.viewWidth + EDGE_TOLERANCE ||
    y + height > context.viewHeight + EDGE_TOLERANCE
  ) {
    throw new Error('The image must stay on its page');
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
export function placeImage(context: ImageContext, source: ImageSource, rect: ViewRect): Bounds {
  const { engine, doc, page, viewWidth, viewHeight } = context;
  checkRect(context, rect);

  const object = engine.FPDFPageObj_NewImageObj(doc);
  if (!object) throw new Error('The image could not be created');
  const matrix = matrixFor(readViewMatrix(engine, page, viewWidth, viewHeight), rect);
  try {
    if (source.kind === 'jpeg') loadJpeg(engine, object, source.bytes);
    else loadPixels(engine, object, source.rgba, source.width, source.height);
    // Labelled as the editor's own, so it can be told from the pictures the PDF came with.
    if (!writeMatrix(engine, object, matrix) || !addMark(engine, object, ADDED_IMAGE_MARK)) {
      throw new Error('The image could not be created');
    }
  } catch (error) {
    engine.FPDFPageObj_Destroy(object);
    throw error;
  }
  engine.FPDFPage_InsertObject(page, object);
  return boundsOf(matrix);
}

/** Lists the pictures the editor added to a page, in the order they are drawn. */
export function readAddedImages(engine: Engine, page: number, viewWidth: number, viewHeight: number): AddedImage[] {
  const images: AddedImage[] = [];
  let view: Matrix | undefined;
  const count = engine.FPDFPage_CountObjects(page);
  for (let order = 0; order < count; order++) {
    const handle = engine.FPDFPage_GetObject(page, order);
    if (engine.FPDFPageObj_GetType(handle) !== PAGE_OBJECT_IMAGE) continue;
    if (!hasMark(engine, handle, ADDED_IMAGE_MARK)) continue;
    view ??= readViewMatrix(engine, page, viewWidth, viewHeight);
    const rect = rectOf(view, readMatrix(engine, handle));
    // A picture that has since been turned by other software is left alone.
    if (rect) images.push({ handle, order, rect });
  }
  return images;
}

/**
 * Moves a picture, or changes its size, so that it fills another rectangle
 * of its page. Returns the two parts of the page that now look different:
 * where the picture was, and where it is.
 */
export function moveImage(context: ImageContext, image: AddedImage, rect: ViewRect): Bounds[] {
  const { engine, page, viewWidth, viewHeight } = context;
  checkRect(context, rect);
  const from = boundsOf(readMatrix(engine, image.handle));
  const matrix = matrixFor(readViewMatrix(engine, page, viewWidth, viewHeight), rect);
  if (!writeMatrix(engine, image.handle, matrix)) throw new Error('The image could not be moved');
  return [from, boundsOf(matrix)];
}

/** Takes a picture off its page. Returns the part of the page it covered. */
export function removeImage(context: ImageContext, image: AddedImage): Bounds {
  const { engine, page } = context;
  const from = boundsOf(readMatrix(engine, image.handle));
  if (!engine.FPDFPage_RemoveObject(page, image.handle)) throw new Error('The image could not be removed');
  engine.FPDFPageObj_Destroy(image.handle);
  return from;
}
