import type {
  FailureCode,
  TextStyle,
  WorkerFailure,
  WorkerRequest,
  WorkerResponse,
  WorkerResults,
} from './protocol.ts';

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

  edit(pageIndex: number, runId: number, revision: number, text: string, zoom: number, pixelRatio: number) {
    return this.send<'edit'>({ type: 'edit', pageIndex, runId, revision, text, zoom, pixelRatio });
  }

  /** Adds a line of new text. `x` and `y` say where its baseline starts, in PDF points from the page's top-left corner. */
  addText(pageIndex: number, x: number, y: number, text: string, style: TextStyle, zoom: number, pixelRatio: number) {
    return this.send<'addText'>({ type: 'addText', pageIndex, x, y, text, style, zoom, pixelRatio });
  }

  /** Moves a line of text. `dx` and `dy` are in PDF points as the page is shown: right and down are positive. */
  move(pageIndex: number, runId: number, revision: number, dx: number, dy: number, zoom: number, pixelRatio: number) {
    return this.send<'move'>({ type: 'move', pageIndex, runId, revision, dx, dy, zoom, pixelRatio });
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
