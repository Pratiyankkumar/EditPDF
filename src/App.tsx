import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import './App.css';
import { EmptyState } from './components/EmptyState.tsx';
import { pageElementId } from './components/pageElement.ts';
import { PageView } from './components/PageView.tsx';
import { Landing } from './landing/Landing.tsx';
import { describeError, type Notice } from './messages.ts';
import { PdfClient } from './pdf/client.ts';
import type { HistoryState, PageSize } from './pdf/protocol.ts';

interface OpenDocument {
  /** Changes with every opened file, so pages from a previous file are discarded. */
  generation: number;
  name: string;
  pages: PageSize[];
  zoom: number;
  pixelRatio: number;
}

/** The latest undo or redo: `version` counts them, `pageIndex` is the page it changed, or -1. */
interface HistoryStep {
  version: number;
  pageIndex: number;
}

const NO_HISTORY: HistoryState = { canUndo: false, canRedo: false, stateId: 0 };
const NO_STEP: HistoryStep = { version: 0, pageIndex: -1 };

const IS_APPLE = /Mac|iPhone|iPad/.test(navigator.platform);
const UNDO_SHORTCUT = IS_APPLE ? '⌘Z' : 'Ctrl+Z';
const REDO_SHORTCUT = IS_APPLE ? '⇧⌘Z' : 'Ctrl+Y';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 1.5;
const PAGE_MARGIN = 32;

let sharedClient: PdfClient | undefined;

/** One worker serves the whole app for as long as the tab is open. */
function getClient(): PdfClient {
  sharedClient ??= new PdfClient();
  return sharedClient;
}

/** Fits the widest page to the window, within sensible limits. */
function chooseZoom(pages: PageSize[]): number {
  const widest = Math.max(...pages.map((page) => page.width));
  const available = window.innerWidth - PAGE_MARGIN * 2;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, available / widest));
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
  const generation = useRef(0);
  // A visitor sees the landing page until they ask to start editing or open a file.
  const [started, setStarted] = useState(false);
  const [openDocument, setOpenDocument] = useState<OpenDocument | null>(null);
  const [opening, setOpening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState(NO_HISTORY);
  // The state of the document the user last downloaded, or the file as opened.
  const [savedStateId, setSavedStateId] = useState(0);
  const [step, setStep] = useState(NO_STEP);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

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
          zoom: chooseZoom(pages),
          pixelRatio: Math.min(3, Math.max(1, window.devicePixelRatio || 1)),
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
      URL.revokeObjectURL(url);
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

  // Dropping a PDF anywhere on the window opens it.
  useEffect(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    const handleDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(true);
    };
    const handleDragLeave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDragging(false);
    };
    const handleDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(false);
      const file = event.dataTransfer?.files[0];
      if (file) void openFile(file);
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

  const chooseFile = () => fileInput.current?.click();

  const start = () => {
    setStarted(true);
    window.scrollTo(0, 0);
  };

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

      {openDocument ? (
        <>
          <header className="toolbar">
            <div className="toolbar-file">
              <span className="toolbar-name" title={openDocument.name}>
                {openDocument.name}
              </span>
              <span className="toolbar-hint">
                {unsaved ? 'Edited · not downloaded yet' : 'Click any text to edit it. Enter saves, Esc cancels.'}
              </span>
            </div>
            <div className="toolbar-actions">
              <button
                type="button"
                className="button is-icon"
                onClick={() => void stepHistory('undo')}
                disabled={!history.canUndo || opening}
                aria-label="Undo"
                title={`Undo (${UNDO_SHORTCUT})`}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path d="M9 14 4 9l5-5" />
                  <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
                </svg>
              </button>
              <button
                type="button"
                className="button is-icon"
                onClick={() => void stepHistory('redo')}
                disabled={!history.canRedo || opening}
                aria-label="Redo"
                title={`Redo (${REDO_SHORTCUT})`}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path d="m15 14 5-5-5-5" />
                  <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
                </svg>
              </button>
              <button type="button" className="button" onClick={chooseFile} disabled={opening || saving}>
                {opening ? 'Opening…' : 'Open another'}
              </button>
              <button type="button" className="button is-primary" onClick={download} disabled={opening || saving}>
                {saving ? 'Preparing…' : 'Download PDF'}
              </button>
            </div>
          </header>
          <main className="pages">
            {openDocument.pages.map((size, pageIndex) => (
              <PageView
                key={`${openDocument.generation}-${pageIndex}`}
                client={client}
                pageIndex={pageIndex}
                pageCount={openDocument.pages.length}
                size={size}
                zoom={openDocument.zoom}
                pixelRatio={openDocument.pixelRatio}
                version={step.version}
                changedByLatestStep={step.pageIndex === pageIndex}
                onNotice={setNotice}
                onEdited={setHistory}
                onOutOfDate={refreshPages}
              />
            ))}
          </main>
        </>
      ) : started ? (
        <EmptyState busy={opening} onChooseFile={chooseFile} onOpenSample={openSample} />
      ) : (
        <Landing onStart={start} />
      )}

      {notice && (
        <div className={`notice is-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
          <span>{notice.text}</span>
          <button type="button" className="notice-dismiss" aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}

      {dragging && <div className="drop-target">Drop the PDF to open it</div>}
    </div>
  );
}
