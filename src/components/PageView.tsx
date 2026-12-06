import { useCallback, useEffect, useRef, useState } from 'react';
import { describeEdit, describeError, type Notice } from '../messages.ts';
import { PdfError, type PdfClient } from '../pdf/client.ts';
import type { HistoryState, PageSize, PageSnapshot, RunView } from '../pdf/protocol.ts';
import { pageElementId } from './pageElement.ts';
import { RunEditor } from './RunEditor.tsx';

interface Props {
  client: PdfClient;
  pageIndex: number;
  pageCount: number;
  size: PageSize;
  /** CSS pixels per PDF point. */
  zoom: number;
  pixelRatio: number;
  /** Changes whenever an undo or redo replaces the document, so the page is read again. */
  version: number;
  /** True when this page is the one the latest undo or redo changed. */
  changedByLatestStep: boolean;
  onNotice(notice: Notice | null): void;
  onEdited(history: HistoryState): void;
  /** Called when the pages on screen may no longer match the document. */
  onOutOfDate(): void;
}

interface Editing {
  run: RunView;
  background: string;
}

/** Reads the page colour just left of a run, to paint behind the text field. */
function sampleBackground(canvas: HTMLCanvasElement | null, run: RunView, cssWidth: number): string {
  const context = canvas?.getContext('2d', { willReadFrequently: true });
  if (!canvas || !context) return '#ffffff';
  const scale = canvas.width / cssWidth;
  const x = Math.min(canvas.width - 1, Math.max(0, Math.round((run.x - 2) * scale)));
  const y = Math.min(canvas.height - 1, Math.max(0, Math.round((run.y + run.height / 2) * scale)));
  const [red, green, blue] = context.getImageData(x, y, 1, 1).data;
  return `rgb(${red}, ${green}, ${blue})`;
}

/** Finds the line that differs between two versions of a page: one that appeared, or failing that one that went. */
function findChangedRun(before: PageSnapshot, after: PageSnapshot): RunView | undefined {
  const sameLine = (a: RunView, b: RunView) =>
    a.text === b.text && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.width - b.width) < 1;
  return (
    after.runs.find((run) => !before.runs.some((other) => sameLine(run, other))) ??
    before.runs.find((run) => !after.runs.some((other) => sameLine(run, other)))
  );
}

/** Scrolls the window so that a line of the page is visible, if it is not already. */
function scrollToRun(page: HTMLElement, run: RunView): void {
  const toolbarHeight = document.querySelector('.toolbar')?.getBoundingClientRect().height ?? 0;
  const top = page.getBoundingClientRect().top + run.y;
  const margin = 16;
  if (top >= toolbarHeight + margin && top + run.height <= window.innerHeight - margin) return;
  window.scrollBy({ top: top - window.innerHeight / 3 });
}

/** One page: its rendered image, with clickable boxes over each editable line. */
export function PageView({
  client,
  pageIndex,
  pageCount,
  size,
  zoom,
  pixelRatio,
  version,
  changedByLatestStep,
  onNotice,
  onEdited,
  onOutOfDate,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [nearViewport, setNearViewport] = useState(false);
  const [snapshot, setSnapshot] = useState<PageSnapshot | null>(null);
  // The zoom the snapshot on screen was made for, which trails `zoom` while a new one is on its way.
  const [snapshotZoom, setSnapshotZoom] = useState(zoom);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  // What is on screen now, and which request it answered, for use outside rendering.
  const shown = useRef<PageSnapshot | null>(null);
  const shownFor = useRef('');

  const show = useCallback((next: PageSnapshot, madeForZoom: number) => {
    shown.current = next;
    setSnapshot(next);
    setSnapshotZoom(madeForZoom);
  }, []);

  const cssWidth = size.width * zoom;
  const cssHeight = size.height * zoom;

  // Pages are only rendered, and only re-read after an undo, while close to the visible area.
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setNearViewport(entry.isIntersecting);
      },
      { rootMargin: '800px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const wanted = `${version}|${zoom}|${pixelRatio}`;
    if (!nearViewport || shownFor.current === wanted) return;
    let cancelled = false;
    client
      .page(pageIndex, zoom, pixelRatio)
      .then((loaded) => {
        if (cancelled) return;
        const previous = shown.current;
        shownFor.current = wanted;
        show(loaded, zoom);
        setFailed(false);
        // A line being edited belongs to the page as it was, so the field is closed.
        setEditing(null);
        if (previous && changedByLatestStep && container.current) {
          const changed = findChangedRun(previous, loaded);
          if (changed) scrollToRun(container.current, changed);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setFailed(true);
        onNotice({ kind: 'error', text: describeError(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [client, nearViewport, pageIndex, zoom, pixelRatio, version, changedByLatestStep, show, onNotice]);

  useEffect(() => {
    const element = canvas.current;
    if (!element || !snapshot) return;
    element.width = snapshot.pixelWidth;
    element.height = snapshot.pixelHeight;
    const image = new ImageData(new Uint8ClampedArray(snapshot.pixels), snapshot.pixelWidth, snapshot.pixelHeight);
    element.getContext('2d', { willReadFrequently: true })?.putImageData(image, 0, 0);
  }, [snapshot]);

  const startEditing = (run: RunView) => {
    if (busy) return;
    onNotice(null);
    // The line's position belongs to the snapshot, so the page width must be the snapshot's too.
    setEditing({ run, background: sampleBackground(canvas.current, run, size.width * snapshotZoom) });
  };

  const commit = async (text: string) => {
    if (!snapshot || !editing) return;
    setBusy(true);
    try {
      const result = await client.edit(pageIndex, editing.run.id, snapshot.revision, text, zoom, pixelRatio);
      show(result.snapshot, zoom);
      setEditing(null);
      onEdited(result.history);
      onNotice(describeEdit(result.summary));
    } catch (error) {
      onNotice({ kind: 'error', text: describeError(error) });
      // Unsupported characters leave the page untouched, so the field stays open
      // for the user to fix the text. After any other failure what is on screen
      // can no longer be trusted, so every page is read again.
      const fixable = error instanceof PdfError && error.code === 'unsupported-characters';
      if (!fixable) {
        setEditing(null);
        onOutOfDate();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={container}
      id={pageElementId(pageIndex)}
      className="page"
      style={{ width: cssWidth, height: cssHeight }}
      aria-label={`Page ${pageIndex + 1} of ${pageCount}`}
      role="group"
    >
      <canvas ref={canvas} className="page-image" />
      {!snapshot && <div className="page-placeholder">{failed ? 'This page could not be shown.' : 'Loading page…'}</div>}
      {snapshot && (
        <div
          className={busy ? 'page-runs is-busy' : 'page-runs'}
          // Until the page arrives at a new zoom, the boxes made for the old one are scaled to fit.
          style={snapshotZoom === zoom ? undefined : { transform: `scale(${zoom / snapshotZoom})` }}
        >
          {snapshot.runs.map((run) =>
            editing?.run.id === run.id ? null : run.editable ? (
              <button
                key={run.id}
                type="button"
                className="run"
                style={{ left: run.x, top: run.y, width: run.width, height: run.height }}
                aria-label={`Edit text: ${run.text}`}
                onClick={() => startEditing(run)}
              />
            ) : (
              <div
                key={run.id}
                className="run is-locked"
                style={{ left: run.x, top: run.y, width: run.width, height: run.height }}
                title={
                  snapshot.locked
                    ? 'Text on this page cannot be edited yet: changing it would alter other parts of the page'
                    : 'This text cannot be edited yet'
                }
              />
            ),
          )}
          {editing && (
            <RunEditor
              key={`${snapshot.revision}-${editing.run.id}`}
              run={editing.run}
              background={editing.background}
              busy={busy}
              onCommit={commit}
              onCancel={() => {
                // Any message on screen was about this edit, which is now abandoned.
                onNotice(null);
                setEditing(null);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
