import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import { UnsupportedCharactersError } from './edit.ts';
import { createEngine, PdfOpenError, type Engine } from './engine.ts';
import type { FontLoader } from './fonts.ts';
import { UnreadableImageError, type ImageSource } from './image.ts';
import type { ImagePayload, WorkerFailure, WorkerRequest, WorkerResponse, WorkerResults } from './protocol.ts';
import { DocumentSession, PageDamageError, StalePageError } from './session.ts';

// The app is type-checked against the DOM library, which describes `self` as a
// window. This is the part of the worker scope the file actually uses.
interface WorkerScope {
  location: { origin: string };
  onmessage: ((event: MessageEvent<{ id: number; request: WorkerRequest }>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}
const scope = self as unknown as WorkerScope;

let enginePromise: Promise<Engine> | undefined;
let session: DocumentSession | undefined;

function loadEngine(): Promise<Engine> {
  if (!enginePromise) {
    enginePromise = fetch(wasmUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`The PDF engine could not be downloaded (${response.status})`);
        return response.arrayBuffer();
      })
      .then(createEngine);
    // A failed download should be retried on the next request, not remembered.
    enginePromise.catch(() => {
      enginePromise = undefined;
    });
  }
  return enginePromise;
}

const loadFont: FontLoader = async (fileName) => {
  const url = new URL(`${import.meta.env.BASE_URL}fonts/${fileName}`, scope.location.origin);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The font ${fileName} could not be downloaded (${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
};

function requireSession(): DocumentSession {
  if (!session) throw new Error('No document is open');
  return session;
}

function readImage(image: ImagePayload): ImageSource {
  return image.kind === 'jpeg'
    ? { kind: 'jpeg', bytes: new Uint8Array(image.bytes) }
    : { kind: 'pixels', rgba: new Uint8Array(image.rgba), width: image.width, height: image.height };
}

type Handled<T extends WorkerRequest['type']> = { result: WorkerResults[T]; transfer: Transferable[] };

async function handle(request: WorkerRequest): Promise<Handled<WorkerRequest['type']>> {
  switch (request.type) {
    case 'open': {
      const engine = await loadEngine();
      // The new file is opened first, so a file that fails to open leaves the current one in place.
      const next = DocumentSession.open(engine, new Uint8Array(request.bytes), loadFont);
      session?.close();
      session = next;
      return { result: { pages: session.pageSizes, history: session.history }, transfer: [] };
    }
    case 'page': {
      const snapshot = requireSession().snapshot(request.pageIndex, request.zoom, request.pixelRatio);
      return { result: snapshot, transfer: [snapshot.pixels] };
    }
    case 'edit': {
      const current = requireSession();
      const { pageIndex, runId, revision, text, restyle } = request;
      const outcome = await current.edit(pageIndex, runId, revision, text, restyle);
      const snapshot = current.snapshot(request.pageIndex, request.zoom, request.pixelRatio);
      return { result: { summary: outcome, snapshot, history: current.history }, transfer: [snapshot.pixels] };
    }
    case 'addText': {
      const current = requireSession();
      await current.addText(request.pageIndex, { x: request.x, y: request.y }, request.text, request.style);
      const snapshot = current.snapshot(request.pageIndex, request.zoom, request.pixelRatio);
      return { result: { snapshot, history: current.history }, transfer: [snapshot.pixels] };
    }
    case 'move': {
      const current = requireSession();
      await current.move(request.pageIndex, request.runId, request.revision, { dx: request.dx, dy: request.dy });
      const snapshot = current.snapshot(request.pageIndex, request.zoom, request.pixelRatio);
      return { result: { snapshot, history: current.history }, transfer: [snapshot.pixels] };
    }
    case 'addImage': {
      const current = requireSession();
      const { x, y, width, height } = request;
      await current.addImage(request.pageIndex, readImage(request.image), { x, y, width, height });
      const snapshot = current.snapshot(request.pageIndex, request.zoom, request.pixelRatio);
      return { result: { snapshot, history: current.history }, transfer: [snapshot.pixels] };
    }
    case 'addShape': {
      const current = requireSession();
      const { x, y, width, height } = request;
      await current.addShape(request.pageIndex, request.kind, request.color, { x, y, width, height });
      const snapshot = current.snapshot(request.pageIndex, request.zoom, request.pixelRatio);
      return { result: { snapshot, history: current.history }, transfer: [snapshot.pixels] };
    }
    case 'addDrawing': {
      const current = requireSession();
      await current.addDrawing(request.pageIndex, request.kind, request.color, request.width, request.points);
      const snapshot = current.snapshot(request.pageIndex, request.zoom, request.pixelRatio);
      return { result: { snapshot, history: current.history }, transfer: [snapshot.pixels] };
    }
    case 'moveItemEnds': {
      const current = requireSession();
      await current.moveItemEnds(request.pageIndex, request.itemId, request.revision, request.ends);
      const snapshot = current.snapshot(request.pageIndex, request.zoom, request.pixelRatio);
      return { result: { snapshot, history: current.history }, transfer: [snapshot.pixels] };
    }
    case 'moveItem': {
      const current = requireSession();
      const { x, y, width, height } = request;
      await current.moveItem(request.pageIndex, request.itemId, request.revision, { x, y, width, height });
      const snapshot = current.snapshot(request.pageIndex, request.zoom, request.pixelRatio);
      return { result: { snapshot, history: current.history }, transfer: [snapshot.pixels] };
    }
    case 'restyleItem': {
      const current = requireSession();
      const { color, width } = request;
      await current.restyleItem(request.pageIndex, request.itemId, request.revision, { color, width });
      const snapshot = current.snapshot(request.pageIndex, request.zoom, request.pixelRatio);
      return { result: { snapshot, history: current.history }, transfer: [snapshot.pixels] };
    }
    case 'erase': {
      const current = requireSession();
      const erased = await current.erase(request.pageIndex, request.points, request.radius);
      const snapshot = current.snapshot(request.pageIndex, request.zoom, request.pixelRatio);
      return { result: { erased, snapshot, history: current.history }, transfer: [snapshot.pixels] };
    }
    case 'removeItem': {
      const current = requireSession();
      await current.removeItem(request.pageIndex, request.itemId, request.revision);
      const snapshot = current.snapshot(request.pageIndex, request.zoom, request.pixelRatio);
      return { result: { snapshot, history: current.history }, transfer: [snapshot.pixels] };
    }
    case 'undo':
    case 'redo': {
      const current = requireSession();
      const pageIndex = request.type === 'undo' ? current.undo() : current.redo();
      return { result: { pageIndex: pageIndex ?? null, history: current.history }, transfer: [] };
    }
    case 'save': {
      const current = requireSession();
      const saved = current.save();
      // A copy is sent: the session keeps its own bytes for undo.
      const bytes = saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) as ArrayBuffer;
      return { result: { bytes, stateId: current.history.stateId }, transfer: [bytes] };
    }
  }
}

function describeFailure(error: unknown): WorkerFailure {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof PdfOpenError) {
    return { code: error.reason === 'password' ? 'password-protected' : 'not-a-pdf', message };
  }
  if (error instanceof UnsupportedCharactersError) {
    return { code: 'unsupported-characters', message, characters: error.characters };
  }
  if (error instanceof UnreadableImageError) return { code: 'unreadable-image', message };
  if (error instanceof StalePageError) return { code: 'stale-page', message };
  if (error instanceof PageDamageError) return { code: 'page-damage', message };
  return { code: 'unknown', message };
}

// Requests run strictly one after another. An edit waits on a font download,
// and a second edit must not start against the page while the first is unfinished.
let queue: Promise<void> = Promise.resolve();

scope.onmessage = (event) => {
  const { id, request } = event.data;
  queue = queue.then(async () => {
    try {
      const { result, transfer } = await handle(request);
      scope.postMessage({ id, ok: true, result }, transfer);
    } catch (error) {
      scope.postMessage({ id, ok: false, failure: describeFailure(error) });
    }
  });
};
