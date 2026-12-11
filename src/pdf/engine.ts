import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';

export type Engine = WrappedPdfiumModule;

/** PDF matrix [a b c d e f]: x' = a*x + c*y + e, y' = b*x + d*y + f. */
export type Matrix = [number, number, number, number, number, number];

export interface Color {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

export interface FontTraits {
  name: string;
  flags: number;
  weight: number;
  italicAngle: number;
}

const FPDF_ERR_PASSWORD = 4;
const FPDF_ANNOT = 0x01;
const FPDF_REVERSE_BYTE_ORDER = 0x10;

export type OpenFailure = 'password' | 'invalid';

export class PdfOpenError extends Error {
  readonly reason: OpenFailure;

  constructor(reason: OpenFailure) {
    super(reason === 'password' ? 'The PDF is password-protected' : 'The file is not a readable PDF');
    this.name = 'PdfOpenError';
    this.reason = reason;
  }
}

export async function createEngine(wasmBinary: ArrayBuffer): Promise<Engine> {
  const engine = await init({ wasmBinary });
  engine.PDFiumExt_Init();
  return engine;
}

interface MemoryViews {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  HEAPU32: Uint32Array;
  HEAPF32: Float32Array;
  HEAPF64: Float64Array;
}

/**
 * The engine's memory, viewed as different number types. The views are
 * replaced whenever the memory grows, so always fetch them fresh.
 */
export function heap(engine: Engine): MemoryViews {
  // The package's types leave these Emscripten views out, though they are present at runtime.
  return engine.pdfium as unknown as MemoryViews;
}

export function malloc(engine: Engine, size: number): number {
  const pointer = engine.pdfium.wasmExports.malloc(size);
  if (!pointer) throw new Error(`Out of memory allocating ${size} bytes`);
  return pointer;
}

export function free(engine: Engine, pointer: number): void {
  engine.pdfium.wasmExports.free(pointer);
}

/** Runs `body` with a temporary buffer that is always released afterwards. */
export function withBuffer<T>(engine: Engine, size: number, body: (pointer: number) => T): T {
  const pointer = malloc(engine, size);
  try {
    return body(pointer);
  } finally {
    free(engine, pointer);
  }
}

export interface OpenDocument {
  doc: number;
  close(): void;
}

export function openDocument(engine: Engine, bytes: Uint8Array): OpenDocument {
  const dataPointer = malloc(engine, bytes.length);
  heap(engine).HEAPU8.set(bytes, dataPointer);
  const doc = engine.FPDF_LoadMemDocument(dataPointer, bytes.length, '');
  if (!doc) {
    const reason = engine.FPDF_GetLastError() === FPDF_ERR_PASSWORD ? 'password' : 'invalid';
    free(engine, dataPointer);
    throw new PdfOpenError(reason);
  }
  return {
    doc,
    close() {
      engine.FPDF_CloseDocument(doc);
      free(engine, dataPointer);
    },
  };
}

export function saveDocument(engine: Engine, doc: number): Uint8Array {
  const writer = engine.PDFiumExt_OpenFileWriter();
  try {
    if (!engine.PDFiumExt_SaveAsCopy(doc, writer)) {
      throw new Error('PDFium failed to save the document');
    }
    const size = engine.PDFiumExt_GetFileWriterSize(writer);
    return withBuffer(engine, size, (buffer) => {
      engine.PDFiumExt_GetFileWriterData(writer, buffer, size);
      return heap(engine).HEAPU8.slice(buffer, buffer + size);
    });
  } finally {
    engine.PDFiumExt_CloseFileWriter(writer);
  }
}

export function readFontName(engine: Engine, font: number): string {
  const length = engine.FPDFFont_GetBaseFontName(font, 0, 0);
  if (length <= 1) return '';
  return withBuffer(engine, length, (buffer) => {
    engine.FPDFFont_GetBaseFontName(font, buffer, length);
    return engine.pdfium.UTF8ToString(buffer);
  });
}

export function readFontTraits(engine: Engine, font: number): FontTraits {
  const italicAngle = withBuffer(engine, 4, (buffer) =>
    engine.FPDFFont_GetItalicAngle(font, buffer) ? heap(engine).HEAP32[buffer >> 2] : 0,
  );
  return {
    name: readFontName(engine, font),
    flags: engine.FPDFFont_GetFlags(font),
    weight: engine.FPDFFont_GetWeight(font),
    italicAngle,
  };
}

/** Size in bytes of the font program embedded in the PDF, or 0 when none is embedded. */
export function readEmbeddedFontSize(engine: Engine, font: number): number {
  return withBuffer(engine, 4, (lengthPointer) => {
    heap(engine).HEAPU32[lengthPointer >> 2] = 0;
    engine.FPDFFont_GetFontData(font, 0, 0, lengthPointer);
    return heap(engine).HEAPU32[lengthPointer >> 2];
  });
}

/** Advance width of one character at the given font size, in text-space units. */
export function glyphAdvance(engine: Engine, font: number, char: string, fontSize: number): number {
  return withBuffer(engine, 4, (buffer) =>
    engine.FPDFFont_GetGlyphWidth(font, char.codePointAt(0) ?? 0, fontSize, buffer)
      ? heap(engine).HEAPF32[buffer >> 2]
      : 0,
  );
}

export function readFontSize(engine: Engine, textObject: number): number {
  return withBuffer(engine, 4, (buffer) => {
    engine.FPDFTextObj_GetFontSize(textObject, buffer);
    return heap(engine).HEAPF32[buffer >> 2];
  });
}

export function readMatrix(engine: Engine, object: number): Matrix {
  return withBuffer(engine, 24, (buffer): Matrix => {
    if (!engine.FPDFPageObj_GetMatrix(object, buffer)) return [1, 0, 0, 1, 0, 0];
    const floats = heap(engine).HEAPF32;
    const base = buffer >> 2;
    return [floats[base], floats[base + 1], floats[base + 2], floats[base + 3], floats[base + 4], floats[base + 5]];
  });
}

export function writeMatrix(engine: Engine, object: number, matrix: Matrix): boolean {
  return withBuffer(engine, 24, (buffer) => {
    heap(engine).HEAPF32.set(matrix, buffer >> 2);
    return engine.FPDFPageObj_SetMatrix(object, buffer);
  });
}

/** A rectangle in page units, where `top` is the larger y. */
export interface Bounds {
  left: number;
  bottom: number;
  right: number;
  top: number;
}

/** The rectangle an object's ink falls within, in page units. */
export function readBounds(engine: Engine, object: number): Bounds | undefined {
  return withBuffer(engine, 16, (buffer) => {
    if (!engine.FPDFPageObj_GetBounds(object, buffer, buffer + 4, buffer + 8, buffer + 12)) return undefined;
    const floats = heap(engine).HEAPF32;
    const base = buffer >> 2;
    return { left: floats[base], bottom: floats[base + 1], right: floats[base + 2], top: floats[base + 3] };
  });
}

export function readFillColor(engine: Engine, object: number): Color | undefined {
  return withBuffer(engine, 16, (buffer) => {
    if (!engine.FPDFPageObj_GetFillColor(object, buffer, buffer + 4, buffer + 8, buffer + 12)) {
      return undefined;
    }
    const values = heap(engine).HEAPU32;
    const base = buffer >> 2;
    return { red: values[base], green: values[base + 1], blue: values[base + 2], alpha: values[base + 3] };
  });
}

export function setObjectText(engine: Engine, textObject: number, text: string): boolean {
  const byteLength = (text.length + 1) * 2;
  return withBuffer(engine, byteLength, (buffer) => {
    engine.pdfium.stringToUTF16(text, buffer, byteLength);
    return engine.FPDFText_SetText(textObject, buffer);
  });
}

/** Renders a page onto a white background and returns RGBA pixels. */
export function renderPage(engine: Engine, page: number, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const bitmap = engine.FPDFBitmap_Create(width, height, 1);
  if (!bitmap) throw new Error('Out of memory rendering the page');
  try {
    engine.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
    engine.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER);
    const buffer = engine.FPDFBitmap_GetBuffer(bitmap);
    const stride = engine.FPDFBitmap_GetStride(bitmap);
    const rowBytes = width * 4;
    const pixels = new Uint8ClampedArray(new ArrayBuffer(rowBytes * height));
    const memory = heap(engine).HEAPU8;
    for (let row = 0; row < height; row++) {
      const start = buffer + row * stride;
      pixels.set(memory.subarray(start, start + rowBytes), row * rowBytes);
    }
    return pixels;
  } finally {
    engine.FPDFBitmap_Destroy(bitmap);
  }
}

// Device coordinates from PDFium are whole numbers, so positions are computed
// on a finer grid and scaled back down to keep sub-pixel accuracy.
const DEVICE_PRECISION = 16;

/** Converts a point in page units to pixels from the page's top-left corner. */
export function pageToView(
  engine: Engine,
  page: number,
  viewWidth: number,
  viewHeight: number,
  pageX: number,
  pageY: number,
): { x: number; y: number } {
  return withBuffer(engine, 8, (buffer) => {
    engine.FPDF_PageToDevice(
      page,
      0,
      0,
      Math.round(viewWidth * DEVICE_PRECISION),
      Math.round(viewHeight * DEVICE_PRECISION),
      0,
      pageX,
      pageY,
      buffer,
      buffer + 4,
    );
    const ints = heap(engine).HEAP32;
    return { x: ints[buffer >> 2] / DEVICE_PRECISION, y: ints[(buffer >> 2) + 1] / DEVICE_PRECISION };
  });
}

/**
 * Describes how a page is shown on screen, as a matrix that takes a point
 * measured in PDF points from the page's top-left corner, with y pointing
 * down, to the page's own units. Text given this matrix sits upright for the
 * reader even on a page stored sideways.
 */
export function readViewMatrix(engine: Engine, page: number, viewWidth: number, viewHeight: number): Matrix {
  const width = Math.round(viewWidth * DEVICE_PRECISION);
  const height = Math.round(viewHeight * DEVICE_PRECISION);
  const toPage = (deviceX: number, deviceY: number) =>
    withBuffer(engine, 16, (buffer) => {
      if (!engine.FPDF_DeviceToPage(page, 0, 0, width, height, 0, deviceX, deviceY, buffer, buffer + 8)) {
        throw new Error('The position on the page could not be worked out');
      }
      const doubles = heap(engine).HEAPF64;
      return { x: doubles[buffer >> 3], y: doubles[(buffer >> 3) + 1] };
    });
  // Measured across the whole page, so rounding to whole device units does not tilt the axes.
  const origin = toPage(0, 0);
  const right = toPage(width, 0);
  const down = toPage(0, height);
  const tidy = (value: number) => Math.round(value * 1e6) / 1e6;
  return [
    tidy((right.x - origin.x) / (width / DEVICE_PRECISION)),
    tidy((right.y - origin.y) / (width / DEVICE_PRECISION)),
    tidy((down.x - origin.x) / (height / DEVICE_PRECISION)),
    tidy((down.y - origin.y) / (height / DEVICE_PRECISION)),
    origin.x,
    origin.y,
  ];
}

/** True if a page object carries a mark of the given name. Marks are labels saved with the object in the PDF. */
export function hasMark(engine: Engine, object: number, name: string): boolean {
  const count = engine.FPDFPageObj_CountMarks(object);
  for (let index = 0; index < count; index++) {
    const mark = engine.FPDFPageObj_GetMark(object, index);
    // The name comes back as UTF-16 with a closing zero.
    const size = (name.length + 1) * 2;
    const found = withBuffer(engine, size + 4, (lengthPointer) => {
      // The length comes first: it must sit at a multiple of four bytes, which the end of the name may not be.
      const buffer = lengthPointer + 4;
      if (!engine.FPDFPageObjMark_GetName(mark, buffer, size, lengthPointer)) return false;
      if (heap(engine).HEAPU32[lengthPointer >> 2] !== size) return false;
      return engine.pdfium.UTF16ToString(buffer) === name;
    });
    if (found) return true;
  }
  return false;
}

/** Labels a page object with a mark, unless it has that mark already. */
export function addMark(engine: Engine, object: number, name: string): boolean {
  return hasMark(engine, object, name) || engine.FPDFPageObj_AddMark(object, name) !== 0;
}
