import type { PreparedImage } from './imageFiles.ts';
import { cropPixels, inkBounds, signatureSize, SIGNATURE_FONT_ID, strokesBounds, type Stroke } from './signature.ts';
import { loadWebFont, webFontFamily } from './webFonts.ts';

/**
 * A finished signature: ink on nothing, cut close around the ink. It is an
 * image like any other once it is on a page.
 */
export interface Signature {
  /** Four bytes a pixel: red, green, blue, and how solid the pixel is. */
  pixels: Uint8ClampedArray;
  /** In pixels. */
  width: number;
  height: number;
  /** The same picture as a PNG the page can show. */
  url: string;
}

/** The longest side a signature is stored with, in pixels: enough to stay sharp when it is made larger on the page. */
const LONGEST_SIDE = 1400;
/** How many times its drawn size a signature is stored at, at the least and at the most. */
const MIN_SCALE = 2;
const MAX_SCALE = 6;
/** The size a typed signature is written at before it is cut out, in pixels. */
const TYPED_SIZE = 220;

/**
 * Draws pen strokes. Each is rounded off into curves through the middles of
 * its segments, so a line drawn fast does not show its corners. `scale` and
 * `offset` place the strokes, which are in the pad's own CSS pixels.
 */
export function drawStrokes(
  context: CanvasRenderingContext2D,
  strokes: readonly Stroke[],
  color: string,
  lineWidth: number,
  scale = 1,
  offset = { x: 0, y: 0 },
): void {
  context.save();
  context.scale(scale, scale);
  context.translate(-offset.x, -offset.y);
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = lineWidth;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    const [first] = stroke;
    if (stroke.length === 1) {
      // The pen was put down and lifted without moving: a dot.
      context.beginPath();
      context.arc(first.x, first.y, lineWidth / 2, 0, Math.PI * 2);
      context.fill();
      continue;
    }
    context.beginPath();
    context.moveTo(first.x, first.y);
    for (let index = 1; index < stroke.length - 1; index += 1) {
      const point = stroke[index];
      const next = stroke[index + 1];
      context.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
    }
    const last = stroke[stroke.length - 1];
    context.lineTo(last.x, last.y);
    context.stroke();
  }
  context.restore();
}

/** Cuts the ink out of a canvas. Returns undefined if nothing was drawn on it. */
function cutOut(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D): Signature | undefined {
  const whole = context.getImageData(0, 0, canvas.width, canvas.height);
  const box = inkBounds(whole.data, canvas.width, canvas.height);
  if (!box) return undefined;
  const pixels = cropPixels(whole.data, canvas.width, box);

  const cut = document.createElement('canvas');
  cut.width = box.width;
  cut.height = box.height;
  cut.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(pixels), box.width, box.height), 0, 0);
  return { pixels, width: box.width, height: box.height, url: cut.toDataURL('image/png') };
}

/** Makes a signature from pen strokes, several times the size they were drawn at. */
export function renderDrawn(strokes: readonly Stroke[], color: string, lineWidth: number): Signature | undefined {
  const bounds = strokesBounds(strokes);
  if (!bounds) return undefined;
  // Room for the thickness of the line, and for its soft edge.
  const margin = lineWidth / 2 + 1;
  const width = bounds.right - bounds.left + margin * 2;
  const height = bounds.bottom - bounds.top + margin * 2;
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, LONGEST_SIDE / Math.max(width, height)));

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return undefined;
  drawStrokes(context, strokes, color, lineWidth, scale, { x: bounds.left - margin, y: bounds.top - margin });
  return cutOut(canvas, context);
}

/** Makes a signature from a typed name, written in the handwriting font. */
export async function renderTyped(text: string, color: string): Promise<Signature | undefined> {
  if (text.trim() === '') return undefined;
  // Without the font the name is written in whatever handwriting the device has, which is still a signature.
  await loadWebFont(SIGNATURE_FONT_ID, false, false).catch(() => undefined);
  const font = `${TYPED_SIZE}px ${webFontFamily(SIGNATURE_FONT_ID)}`;

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return undefined;
  context.font = font;
  const { width } = context.measureText(text);
  // Handwriting swings well outside the space its letters are given, so room is left on every side.
  const margin = TYPED_SIZE / 2;
  canvas.width = Math.ceil(width + margin * 2);
  canvas.height = Math.ceil(TYPED_SIZE * 2);

  // Resizing a canvas clears its settings, so they are made again.
  context.font = font;
  context.fillStyle = color;
  context.textBaseline = 'alphabetic';
  context.fillText(text, margin, TYPED_SIZE * 1.25);
  return cutOut(canvas, context);
}

/** Makes a signature ready to go onto a page as an image. Each call hands over its own copy of the picture. */
export function toPreparedImage(signature: Signature): PreparedImage {
  return {
    payload: {
      kind: 'pixels',
      rgba: signature.pixels.slice().buffer as ArrayBuffer,
      width: signature.width,
      height: signature.height,
    },
    ...signatureSize(signature.width, signature.height),
    url: signature.url,
  };
}
