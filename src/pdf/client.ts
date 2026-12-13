import type {
  FailureCode,
  ImagePayload,
  TextRestyle,
  TextStyle,
  WorkerFailure,
  WorkerRequest,
  WorkerResponse,
  WorkerResults,
} from './protocol.ts';
import type { DrawKind, ShapeKind } from './shapeKinds.ts';

/** A rectangle of a page, in PDF points from the page's top-left corner. */
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A failure reported by the PDF worker. */
export class PdfError extends Error {
  readonly code: FailureCode;
  readonly characters: string[];

  constructor(failure: WorkerFailure) {
    super(failure.message);
    this.name = 'PdfError';
    this.code = failure.code;
    this.characters = failure.characters ?? [];
  }
}

type Pending = { resolve: (value: never) => void; reject: (error: Error) => void };

/** Talks to the PDF worker, which keeps all PDF work off the interface thread. */
export class PdfClient {
  private readonly worker: Worker;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;

  constructor() {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;
      const waiting = this.pending.get(response.id);
      if (!waiting) return;
      this.pending.delete(response.id);
      if (response.ok) waiting.resolve(response.result as never);
      else waiting.reject(new PdfError(response.failure));
    };
    this.worker.onerror = (event) => {
      const error = new PdfError({ code: 'unknown', message: event.message || 'The PDF engine stopped working' });
      for (const waiting of this.pending.values()) waiting.reject(error);
      this.pending.clear();
    };
  }

  private send<T extends WorkerRequest['type']>(
    request: Extract<WorkerRequest, { type: T }>,
    transfer: Transferable[] = [],
  ): Promise<WorkerResults[T]> {
    const id = this.nextId++;
    return new Promise<WorkerResults[T]>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as Pending['resolve'], reject });
      this.worker.postMessage({ id, request }, transfer);
    });
  }

  /** Opens a PDF, replacing any document already open. The bytes are handed over to the worker. */
  open(bytes: ArrayBuffer) {
    return this.send<'open'>({ type: 'open', bytes }, [bytes]);
  }

  page(pageIndex: number, zoom: number, pixelRatio: number) {
    return this.send<'page'>({ type: 'page', pageIndex, zoom, pixelRatio });
  }

  /** Replaces the text of a line, and gives it another font, size or colour if `restyle` asks for one. */
  edit(
    pageIndex: number,
    runId: number,
    revision: number,
    text: string,
    restyle: TextRestyle | undefined,
    zoom: number,
    pixelRatio: number,
  ) {
    return this.send<'edit'>({ type: 'edit', pageIndex, runId, revision, text, restyle, zoom, pixelRatio });
  }

  /** Adds a line of new text. `x` and `y` say where its baseline starts, in PDF points from the page's top-left corner. */
  addText(pageIndex: number, x: number, y: number, text: string, style: TextStyle, zoom: number, pixelRatio: number) {
    return this.send<'addText'>({ type: 'addText', pageIndex, x, y, text, style, zoom, pixelRatio });
  }

  /** Moves a line of text. `dx` and `dy` are in PDF points as the page is shown: right and down are positive. */
  move(pageIndex: number, runId: number, revision: number, dx: number, dy: number, zoom: number, pixelRatio: number) {
    return this.send<'move'>({ type: 'move', pageIndex, runId, revision, dx, dy, zoom, pixelRatio });
  }

  /**
   * Puts a picture on a page. `rect` is the part of the page it fills, in PDF
   * points from the page's top-left corner. The picture's data is handed over to the worker.
   */
  addImage(pageIndex: number, image: ImagePayload, rect: Rect, zoom: number, pixelRatio: number) {
    const { x, y, width, height } = rect;
    return this.send<'addImage'>({ type: 'addImage', pageIndex, image, x, y, width, height, zoom, pixelRatio }, [
      image.kind === 'jpeg' ? image.bytes : image.rgba,
    ]);
  }

  /** Puts a whiteout, a highlight, a tick or a cross on a page, filling `rect`. `color` is written as #rrggbb. */
  addShape(pageIndex: number, kind: ShapeKind, color: string, rect: Rect, zoom: number, pixelRatio: number) {
    const { x, y, width, height } = rect;
    return this.send<'addShape'>({ type: 'addShape', pageIndex, kind, color, x, y, width, height, zoom, pixelRatio });
  }

  /**
   * Draws on a page with a pen `width` points thick. `points` are x and y in
   * turn, in PDF points from the page's top-left corner: every point of a
   * freehand line, the two ends of a line or an arrow, or two opposite
   * corners of a box or a circle. `color` is written as #rrggbb.
   */
  addDrawing(
    pageIndex: number,
    kind: DrawKind,
    color: string,
    width: number,
    points: number[],
    zoom: number,
    pixelRatio: number,
  ) {
    return this.send<'addDrawing'>({ type: 'addDrawing', pageIndex, kind, color, width, points, zoom, pixelRatio });
  }

  /** Moves the ends of a line or an arrow: x and y of where it starts, then of where it ends or points. */
  moveItemEnds(
    pageIndex: number,
    itemId: number,
    revision: number,
    ends: [number, number, number, number],
    zoom: number,
    pixelRatio: number,
  ) {
    return this.send<'moveItemEnds'>({ type: 'moveItemEnds', pageIndex, itemId, revision, ends, zoom, pixelRatio });
  }

  /** Moves an image, a shape or a drawing, or changes its size, so that it fills `rect`. */
  moveItem(pageIndex: number, itemId: number, revision: number, rect: Rect, zoom: number, pixelRatio: number) {
    const { x, y, width, height } = rect;
    return this.send<'moveItem'>({
      type: 'moveItem',
      pageIndex,
      itemId,
      revision,
      x,
      y,
      width,
      height,
      zoom,
      pixelRatio,
    });
  }

  /** Gives something drawn another colour, another thickness of pen in PDF points, or both. */
  restyleItem(
    pageIndex: number,
    itemId: number,
    revision: number,
    look: { color?: string; width?: number },
    zoom: number,
    pixelRatio: number,
  ) {
    return this.send<'restyleItem'>({ type: 'restyleItem', pageIndex, itemId, revision, ...look, zoom, pixelRatio });
  }

  /**
   * Rubs out what was drawn where a rubber went. `points` are x and y in
   * turn, in PDF points from the page's top-left corner, and `radius` is how
   * far the rubber reaches from them.
   */
  erase(pageIndex: number, points: number[], radius: number, zoom: number, pixelRatio: number) {
    return this.send<'erase'>({ type: 'erase', pageIndex, points, radius, zoom, pixelRatio });
  }

  /** Takes an image or a shape off its page. */
  removeItem(pageIndex: number, itemId: number, revision: number, zoom: number, pixelRatio: number) {
    return this.send<'removeItem'>({ type: 'removeItem', pageIndex, itemId, revision, zoom, pixelRatio });
  }

  /** Takes back the latest edit. */
  undo() {
    return this.send<'undo'>({ type: 'undo' });
  }

  /** Reapplies the edit most recently undone. */
  redo() {
    return this.send<'redo'>({ type: 'redo' });
  }

  save() {
    return this.send<'save'>({ type: 'save' });
  }

  dispose(): void {
    this.worker.terminate();
    this.pending.clear();
  }
}
