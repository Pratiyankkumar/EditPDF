import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react';
import './App.css';
import { EmptyState } from './components/EmptyState.tsx';
import { pageElementId } from './components/pageElement.ts';
import { PageView } from './components/PageView.tsx';
import { SignatureDialog } from './components/SignatureDialog.tsx';
import { Tips } from './components/Tips.tsx';
import { Toolbar } from './components/Toolbar.tsx';
import { IMAGE_FILE_TYPES, isImageFile, prepareImage, type IncomingImage, type PreparedImage } from './imageFiles.ts';
import type { LineEdit, LineStyle } from './lineStyle.ts';
import { describeError, IMAGE_NEEDS_DOCUMENT, IMAGE_UNREADABLE, type Notice } from './messages.ts';
import { PdfClient } from './pdf/client.ts';
import { DEFAULT_STROKE_WIDTH } from './pdf/drawing.ts';
import { endPinch, usePinch, type ScreenPoint } from './pinch.ts';
import type { HistoryState, PageSize, TextStyle } from './pdf/protocol.ts';
import { DEFAULT_HIGHLIGHT_COLOR, type DrawnPick } from './shapeTools.ts';
import { toPreparedImage, type Signature } from './signatureImage.ts';
import { DEFAULT_TEXT_STYLE, type Tool } from './textTools.ts';
import { loadWebFont } from './webFonts.ts';
import { fitZoom, pixelRatioFor, TOUCH_PAGE_PIXELS, zoomLimits } from './zoom.ts';

interface OpenDocument {
  /** Changes with every opened file, so pages from a previous file are discarded. */
  generation: number;
  name: string;
  pages: PageSize[];
  zoom: number;
  /** How many pixels the screen had to a CSS pixel when the file was opened. */
  screenRatio: number;
}

/** The latest undo or redo: `version` counts them, `pageIndex` is the page it changed, or -1. */
interface HistoryStep {
  version: number;
  pageIndex: number;
}

const NO_HISTORY: HistoryState = { canUndo: false, canRedo: false, stateId: 0 };
const NO_STEP: HistoryStep = { version: 0, pageIndex: -1 };

/** The spot of the document that stays put on screen while the zoom changes. */
interface ZoomAnchor {
  pageIndex: number;
  /** How far down the page the spot is, as a share of the page's height. */
  share: number;
  /** Where the spot sits on screen, in pixels from the top of the window. */
  screenY: number;
  /** The same from side to side, when the spot is one that fingers were on: a share of the page's width, and pixels from the left of the window. */
  across?: { share: number; screenX: number };
}

/** Where a new image is to go: which page, and where on it, in PDF points from the page's top-left corner. */
interface ImageTarget {
  pageIndex: number;
  centre: { x: number; y: number };
}

let nextIncomingId = 1;

/** True on a phone or a tablet, where a finger is what points. */
const TOUCH_SCREEN = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
/** Two zooms closer than this are the same zoom. */
const SAME_ZOOM = 0.001;

let sharedClient: PdfClient | undefined;

/** One worker serves the whole app for as long as the tab is open. */
function getClient(): PdfClient {
  sharedClient ??= new PdfClient();
  return sharedClient;
}

/** Finds the part of the document at the top of the visible area, just under the toolbar. */
function findZoomAnchor(pageCount: number): ZoomAnchor | null {
  const screenY = document.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? 0;
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const box = document.getElementById(pageElementId(pageIndex))?.getBoundingClientRect();
    // The first page that reaches below the line is the one the reader is looking at.
    if (box && box.bottom > screenY) return { pageIndex, share: (screenY - box.top) / box.height, screenY };
  }
  return null;
}

/** Finds the part of the document under a point of the window, or nearest to it: where two fingers were lifted. */
function findAnchorAt(pageCount: number, at: ScreenPoint): ZoomAnchor | null {
  let nearest: { pageIndex: number; box: DOMRect; away: number } | null = null;
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const box = document.getElementById(pageElementId(pageIndex))?.getBoundingClientRect();
    if (!box) continue;
    const away = Math.max(box.top - at.y, at.y - box.bottom, 0);
    if (!nearest || away < nearest.away) nearest = { pageIndex, box, away };
  }
  if (!nearest) return null;
  const { pageIndex, box } = nearest;
  return {
    pageIndex,
    share: (at.y - box.top) / box.height,
    screenY: at.y,
    across: { share: (at.x - box.left) / box.width, screenX: at.x },
  };
}

/**
 * Finds where a new image should go. Dropped on a page, it goes where it was
 * dropped. Otherwise it goes in the middle of what can be seen of the page
 * that has most of itself on screen.
 */
function findImageTarget(
  pageCount: number,
  zoom: number,
  point?: { clientX: number; clientY: number },
): ImageTarget | null {
  const top = document.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? 0;
  let best: { pageIndex: number; box: DOMRect; visible: number } | null = null;
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const box = document.getElementById(pageElementId(pageIndex))?.getBoundingClientRect();
    if (!box) continue;
    const dropped =
      point &&
      point.clientX >= box.left &&
      point.clientX <= box.right &&
      point.clientY >= box.top &&
      point.clientY <= box.bottom;
    if (dropped) {
      return { pageIndex, centre: { x: (point.clientX - box.left) / zoom, y: (point.clientY - box.top) / zoom } };
    }
    const visible = Math.min(box.bottom, window.innerHeight) - Math.max(box.top, top);
    if (visible > (best?.visible ?? 0)) best = { pageIndex, box, visible };
  }
  if (!best) return null;
  const { box } = best;
  const middleX = (Math.max(box.left, 0) + Math.min(box.right, window.innerWidth)) / 2;
  const middleY = (Math.max(box.top, top) + Math.min(box.bottom, window.innerHeight)) / 2;
  return { pageIndex: best.pageIndex, centre: { x: (middleX - box.left) / zoom, y: (middleY - box.top) / zoom } };
}

/** Brings a page into view when none of it is on screen. */
function revealPage(pageIndex: number): void {
  const element = document.getElementById(pageElementId(pageIndex));
  if (!element) return;
  const box = element.getBoundingClientRect();
  if (box.bottom < 0 || box.top > window.innerHeight) element.scrollIntoView({ block: 'start' });
}

/** True when a key press is going to a text field, which has its own undo. */
function isTyping(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLElement && target.isContentEditable;
}

function editedFileName(name: string): string {
  const base = name.replace(/\.pdf$/i, '');
  return `${base}-edited.pdf`;
}

export default function App() {
  const client = getClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const pagesElement = useRef<HTMLElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [openDocument, setOpenDocument] = useState<OpenDocument | null>(null);
  const [opening, setOpening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState(NO_HISTORY);
  // The state of the document the user last downloaded, or the file as opened.
  const [savedStateId, setSavedStateId] = useState(0);
  const [step, setStep] = useState(NO_STEP);
  // What is being dragged over the window from outside, if anything: a file to open, or an image to add.
  const [dragging, setDragging] = useState<'pdf' | 'image' | null>(null);
  const [incoming, setIncoming] = useState<IncomingImage | null>(null);
  // The window for making a signature, and the signature last made in it. Neither outlives the tab.
  const [signing, setSigning] = useState(false);
  const [lastSignature, setLastSignature] = useState<Signature | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [tool, setTool] = useState<Tool>('edit-text');
  const [textStyle, setTextStyle] = useState<TextStyle>(DEFAULT_TEXT_STYLE);
  const [highlightColor, setHighlightColor] = useState(DEFAULT_HIGHLIGHT_COLOR);
  // How thick the pen is that draws freehand, and the lines, arrows, boxes and circles, in PDF points.
  const [strokeWidth, setStrokeWidth] = useState(DEFAULT_STROKE_WIDTH);
  // The line being edited on whichever page it is, with the look chosen for it in the toolbar.
  const [lineEdit, setLineEdit] = useState<LineEdit | null>(null);
  // Something drawn that is chosen on whichever page it is, for the toolbar to show and change how it looks.
  const [drawnPick, setDrawnPick] = useState<DrawnPick | null>(null);

  const open = useCallback(
    async (name: string, readBytes: () => Promise<ArrayBuffer>) => {
      setOpening(true);
      setNotice(null);
      try {
        const { pages, history: opened } = await client.open(await readBytes());
        if (pages.length === 0) throw new Error('The PDF has no pages');
        generation.current += 1;
        setOpenDocument({
          generation: generation.current,
          name,
          pages,
          zoom: fitZoom(pages, window.innerWidth),
          screenRatio: window.devicePixelRatio || 1,
        });
        setHistory(opened);
        setSavedStateId(opened.stateId);
        setStep(NO_STEP);
        window.scrollTo(0, 0);
      } catch (error) {
        // A file that fails to open leaves the current document, if any, open and untouched.
        setNotice({ kind: 'error', text: describeError(error) });
      } finally {
        setOpening(false);
      }
    },
    [client],
  );

  const openFile = useCallback((file: File) => open(file.name, () => file.arrayBuffer()), [open]);

  const openSample = useCallback(
    (fileName: string, label: string) =>
      open(`${label.toLowerCase()}-sample.pdf`, async () => {
        const response = await fetch(`${import.meta.env.BASE_URL}samples/${fileName}`);
        if (!response.ok) throw new Error(`The sample could not be downloaded (${response.status})`);
        return response.arrayBuffer();
      }),
    [open],
  );

  const handleFileChosen = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Clearing the field lets the same file be chosen again later.
    event.target.value = '';
    if (file) void openFile(file);
  };

  /** Reads an image file and sends it to a page: the one it was dropped on, or the one most in view. */
  const addImageFile = async (file: File, point?: { clientX: number; clientY: number }) => {
    if (!openDocument) {
      setNotice({ kind: 'error', text: IMAGE_NEEDS_DOCUMENT });
      return;
    }
    // Worked out before the file is read, while the pages are still where they were when it was dropped.
    const target = findImageTarget(openDocument.pages.length, openDocument.zoom, point);
    if (!target) return;
    const opened = openDocument.generation;
    setNotice(null);
    let image: PreparedImage;
    try {
      image = await prepareImage(file);
    } catch {
      setNotice({ kind: 'error', text: IMAGE_UNREADABLE });
      return;
    }
    // Another file was opened while this one was being read.
    if (generation.current !== opened) {
      URL.revokeObjectURL(image.url);
      return;
    }
    // Images are taken hold of with the tool that also moves text.
    setTool('edit-text');
    setIncoming({ id: nextIncomingId++, image, ...target });
  };

  const handleImageChosen = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void addImageFile(file);
  };

  /** Puts a signature in the middle of the page most in view, as an image to be dragged into place. */
  const addSignature = (signature: Signature) => {
    setSigning(false);
    // Kept for as long as this tab is open, so that it can go onto another page without being made again.
    setLastSignature(signature);
    if (!openDocument) return;
    const target = findImageTarget(openDocument.pages.length, openDocument.zoom);
    if (!target) return;
    setNotice(null);
    setTool('edit-text');
    setIncoming({ id: nextIncomingId++, image: toPreparedImage(signature), ...target });
  };

  const clearIncoming = useCallback(() => setIncoming(null), []);

  // An edit that ends after another has begun must not take the other's look away with it.
  const endLineEdit = useCallback((id: number) => setLineEdit((current) => (current?.id === id ? null : current)), []);
  const changeLineStyle = useCallback(
    (change: Partial<LineStyle>) =>
      setLineEdit((current) => current && { ...current, style: { ...current.style, ...change } }),
    [],
  );

  // A page that lets go of its drawing must not take away the choice another page has made since.
  const endDrawnPick = useCallback(
    (pageIndex: number) => setDrawnPick((current) => (current?.pageIndex === pageIndex ? null : current)),
    [],
  );

  // The drop handler below is set up once, and reaches the latest version of this through a ref.
  const addDroppedImage = useRef(addImageFile);
  useEffect(() => {
    addDroppedImage.current = addImageFile;
  });

  const download = async () => {
    if (!openDocument) return;
    setSaving(true);
    try {
      const { bytes, stateId } = await client.save();
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = editedFileName(openDocument.name);
      link.click();
      // Not at once: a phone asks before it downloads, and must still find the file there when the answer is yes.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setSavedStateId(stateId);
    } catch (error) {
      setNotice({ kind: 'error', text: describeError(error) });
    } finally {
      setSaving(false);
    }
  };

  const unsaved = openDocument !== null && history.stateId !== savedStateId;

  const stepHistory = useCallback(
    async (direction: 'undo' | 'redo') => {
      setNotice(null);
      try {
        const result = direction === 'undo' ? await client.undo() : await client.redo();
        setHistory(result.history);
        const { pageIndex } = result;
        if (pageIndex === null) return;
        setStep((current) => ({ version: current.version + 1, pageIndex }));
        revealPage(pageIndex);
      } catch (error) {
        setNotice({ kind: 'error', text: describeError(error) });
      }
    },
    [client],
  );

  /** Has every page read again, for when what is on screen may not match the document. */
  const refreshPages = useCallback(() => {
    setStep((current) => ({ version: current.version + 1, pageIndex: -1 }));
  }, []);

  // Undo and redo from the keyboard, except while typing in a line, where the keys undo typing.
  const hasDocument = openDocument !== null;
  useEffect(() => {
    if (!hasDocument) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || isTyping(event.target)) return;
      const key = event.key.toLowerCase();
      const undo = key === 'z' && !event.shiftKey;
      const redo = (key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey);
      if (!undo && !redo) return;
      event.preventDefault();
      void stepHistory(undo ? 'undo' : 'redo');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [hasDocument, stepHistory]);

  // The font for new text is fetched as soon as it is chosen, so it is there by the time the page is clicked.
  const addingText = hasDocument && tool === 'add-text';
  useEffect(() => {
    // A failed download only means the text is typed in a system font; it is saved in the chosen one regardless.
    if (addingText) loadWebFont(textStyle.fontId, textStyle.bold, textStyle.italic).catch(() => undefined);
  }, [addingText, textStyle.fontId, textStyle.bold, textStyle.italic]);

  // Esc puts away any tool that adds to the page. While text is being typed, Esc belongs to its field instead,
  // and an Esc that something else has already used, as to give up a drag, is spent.
  const toolInHand = hasDocument && tool !== 'edit-text';
  useEffect(() => {
    if (!toolInHand) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !isTyping(event.target)) setTool('edit-text');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toolInHand]);

  // Dropping a PDF anywhere on the window opens it, and dropping an image on a page adds it there.
  useEffect(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    const handleDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      // The file itself cannot be read until it is dropped, but its kind can.
      const kind = event.dataTransfer?.items[0]?.type ?? '';
      setDragging(kind.startsWith('image/') ? 'image' : 'pdf');
    };
    const handleDragLeave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDragging(null);
    };
    const handleDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(null);
      const file = event.dataTransfer?.files[0];
      if (!file) return;
      if (isImageFile(file)) void addDroppedImage.current(file, event);
      else void openFile(file);
    };
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
    };
  }, [openFile]);

  // Warn before closing the tab with edits that have not been downloaded.
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  // On a touch screen a page zoomed far in is drawn with fewer pixels than the screen could show, to spare its memory.
  const pixelRatio = openDocument
    ? pixelRatioFor(
        openDocument.pages,
        openDocument.zoom,
        openDocument.screenRatio,
        TOUCH_SCREEN ? TOUCH_PAGE_PIXELS : undefined,
      )
    : 1;

  const chooseFile = () => fileInput.current?.click();
  const chooseImage = () => imageInput.current?.click();

  // Changing the zoom resizes every page, so the window is scrolled to keep
  // what the reader was looking at in the same place on screen.
  const zoomAnchor = useRef<ZoomAnchor | null>(null);
  const setZoom = (zoom: number) => {
    if (!openDocument || zoom === openDocument.zoom) return;
    zoomAnchor.current = findZoomAnchor(openDocument.pages.length);
    setOpenDocument({ ...openDocument, zoom });
  };
  /** Scrolls the window so that the spot is where it was on screen, now that the pages are laid out again. */
  const keepInPlace = (anchor: ZoomAnchor | null) => {
    // Until now the pages were shown as two fingers left them, if that is what changed the zoom.
    endPinch(pagesElement.current);
    const box = anchor && document.getElementById(pageElementId(anchor.pageIndex))?.getBoundingClientRect();
    if (!anchor || !box) return;
    const { across } = anchor;
    window.scrollBy(
      across ? box.left + box.width * across.share - across.screenX : 0,
      box.top + box.height * anchor.share - anchor.screenY,
    );
  };
  const zoom = openDocument?.zoom;
  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    zoomAnchor.current = null;
    keepInPlace(anchor);
  }, [zoom]);

  // Two fingers on the pages make them larger or smaller, and carry them about, as on any touch screen.
  usePinch(pagesElement, hasDocument, {
    limits: () => {
      if (!openDocument) return { least: 1, most: 1 };
      const { smallest, largest } = zoomLimits(openDocument.pages, window.innerWidth);
      // A page already outside the limits, as after the phone is turned on its side, is not forced back by a touch.
      return { least: Math.min(1, smallest / openDocument.zoom), most: Math.max(1, largest / openDocument.zoom) };
    },
    onPinch: (scale, at) => {
      if (!openDocument) return;
      // Measured while the pages are still shown as the fingers left them.
      const anchor = findAnchorAt(openDocument.pages.length, at);
      const next = openDocument.zoom * scale;
      if (Math.abs(next - openDocument.zoom) < SAME_ZOOM) {
        // Carried about and no more: the pages are as large as they were, and only the window is scrolled.
        keepInPlace(anchor);
        return;
      }
      zoomAnchor.current = anchor;
      setOpenDocument({ ...openDocument, zoom: next });
    },
  });

  return (
    <div className="app">
      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,.pdf"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleFileChosen}
      />
      <input
        ref={imageInput}
        type="file"
        accept={IMAGE_FILE_TYPES}
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleImageChosen}
      />

      {openDocument ? (
        <>
          <Toolbar
            fileName={openDocument.name}
            unsaved={unsaved}
            history={history}
            zoom={openDocument.zoom}
            opening={opening}
            saving={saving}
            tool={tool}
            textStyle={textStyle}
            highlightColor={highlightColor}
            strokeWidth={strokeWidth}
            line={lineEdit}
            // Only the tool that takes hold of things has one in hand.
            picked={tool === 'edit-text' ? drawnPick : null}
            onTool={setTool}
            onAddImage={chooseImage}
            onSign={() => setSigning(true)}
            onTextStyle={(change) => setTextStyle((current) => ({ ...current, ...change }))}
            onHighlightColor={setHighlightColor}
            onStrokeWidth={setStrokeWidth}
            onLineStyle={changeLineStyle}
            onUndo={() => void stepHistory('undo')}
            onRedo={() => void stepHistory('redo')}
            onZoom={setZoom}
            onFit={() => setZoom(fitZoom(openDocument.pages, window.innerWidth))}
            onOpenAnother={chooseFile}
            onDownload={() => void download()}
          />
          <main ref={pagesElement} className="pages">
            {openDocument.pages.map((size, pageIndex) => (
              <PageView
                key={`${openDocument.generation}-${pageIndex}`}
                client={client}
                pageIndex={pageIndex}
                pageCount={openDocument.pages.length}
                size={size}
                zoom={openDocument.zoom}
                pixelRatio={pixelRatio}
                version={step.version}
                changedByLatestStep={step.pageIndex === pageIndex}
                tool={tool}
                textStyle={textStyle}
                // Ticks, crosses and what is drawn are in the colour chosen for new text. The highlighter has its own.
                shapeColor={tool === 'highlight' ? highlightColor : textStyle.color}
                strokeWidth={strokeWidth}
                lineEdit={lineEdit}
                onLineEdit={setLineEdit}
                onLineEditEnd={endLineEdit}
                onDrawnPick={setDrawnPick}
                onDrawnPickEnd={endDrawnPick}
                incoming={incoming?.pageIndex === pageIndex ? incoming : null}
                onIncomingTaken={clearIncoming}
                onNotice={setNotice}
                onEdited={setHistory}
                onOutOfDate={refreshPages}
              />
            ))}
          </main>
        </>
      ) : (
        <EmptyState busy={opening} onChooseFile={chooseFile} onOpenSample={openSample} />
      )}

      <Tips />

      {notice && (
        <div className={`notice is-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
          <span>{notice.text}</span>
          <button type="button" className="notice-dismiss" aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}

      {signing && openDocument && (
        <SignatureDialog last={lastSignature} onAdd={addSignature} onClose={() => setSigning(false)} />
      )}

      {dragging === 'pdf' && <div className="drop-target">Drop the PDF to open it</div>}
      {dragging === 'image' && openDocument && (
        <div className="drop-hint" role="status">
          Drop the image where you want it on a page
        </div>
      )}
    </div>
  );
}
