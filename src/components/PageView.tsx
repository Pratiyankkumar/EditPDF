import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { DotsSixVerticalIcon } from '@phosphor-icons/react';
import {
  describeAddError,
  describeEdit,
  describeError,
  describeMoveError,
  LINE_CANNOT_MOVE,
  PAGE_LOCKED_FOR_ADDING,
  type Notice,
} from '../messages.ts';
import { PdfError, type PdfClient } from '../pdf/client.ts';
import type { HistoryState, PageSize, PageSnapshot, RunView, TextStyle } from '../pdf/protocol.ts';
import type { Tool } from '../textTools.ts';
import { trackDrag } from './drag.ts';
import { NewTextEditor } from './NewTextEditor.tsx';
import { baselineBelowMiddle, textWidth } from './newTextStyle.ts';
import { pageElementId } from './pageElement.ts';
import { RunEditor } from './RunEditor.tsx';
import { RunGhost } from './RunGhost.tsx';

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
  /** What a click on the page does. */
  tool: Tool;
  /** How text added to the page will look. */
  textStyle: TextStyle;
  onNotice(notice: Notice | null): void;
  onEdited(history: HistoryState): void;
  /** Called when the pages on screen may no longer match the document. */
  onOutOfDate(): void;
}

interface Editing {
  run: RunView;
  background: string;
}

/** New text on its way onto the page. Positions are in PDF points from the page's top-left corner. */
interface NewText {
  id: number;
  /** Where the baseline starts. */
  x: number;
  baseline: number;
  text: string;
}

/** New text that has been typed and is being added to the PDF. */
interface PendingText extends NewText {
  style: TextStyle;
}

/** A line being dragged to another place on the page. Distances are in CSS pixels. */
interface Moving {
  run: RunView;
  dx: number;
  dy: number;
  background: string;
  /** True once the line has been let go and is being moved in the PDF. */
  dropped: boolean;
}

/** The moved line to put the keyboard back on, once the page has been read again. */
interface MovedLine {
  text: string;
  x: number;
  y: number;
}

/** The size of the handle a line is dragged by, in CSS pixels. */
const GRIP_SIZE = 20;
/** Room between a line and its handle, clear of the outline the line gets under the pointer. */
const GRIP_GAP = 3;
/** How far the arrow keys move a line, in PDF points: a small step, and a large one with Shift. */
const KEY_STEP = 1;
const KEY_STEP_LARGE = 10;

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

let nextNewTextId = 1;

/**
 * Reads the page colour beside a run, to paint behind the text field. The
 * commonest colour in a strip just left of the run is taken, so that the
 * soft edge of a letter, or a rule crossing the strip, does not decide it.
 */
function sampleBackground(canvas: HTMLCanvasElement | null, run: RunView, cssWidth: number): string {
  const context = canvas?.getContext('2d', { willReadFrequently: true });
  if (!canvas || !context) return '#ffffff';
  const scale = canvas.width / cssWidth;
  const left = Math.min(canvas.width - 1, Math.max(0, Math.round((run.x - 7) * scale)));
  const top = Math.min(canvas.height - 1, Math.max(0, Math.round(run.y * scale)));
  const width = Math.max(1, Math.min(canvas.width - left, Math.round(4 * scale)));
  const height = Math.max(1, Math.min(canvas.height - top, Math.round(run.height * scale)));
  const { data } = context.getImageData(left, top, width, height);

  const counts = new Map<string, number>();
  let commonest = '#ffffff';
  let most = 0;
  for (let offset = 0; offset < data.length; offset += 4) {
    const colour = `rgb(${data[offset]}, ${data[offset + 1]}, ${data[offset + 2]})`;
    const count = (counts.get(colour) ?? 0) + 1;
    counts.set(colour, count);
    if (count > most) {
      most = count;
      commonest = colour;
    }
  }
  return commonest;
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
  tool,
  textStyle,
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
  const [draft, setDraft] = useState<NewText | null>(null);
  const [pending, setPending] = useState<PendingText[]>([]);
  const [moving, setMoving] = useState<Moving | null>(null);
  const refocus = useRef<MovedLine | null>(null);
  // Whether a line was being edited when the pointer was last pressed on the page.
  const pressedWhileEditing = useRef(false);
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

  // Painted before the browser draws, so that a line dropped in a new place is never seen back in its old one.
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element || !snapshot) return;
    element.width = snapshot.pixelWidth;
    element.height = snapshot.pixelHeight;
    const image = new ImageData(new Uint8ClampedArray(snapshot.pixels), snapshot.pixelWidth, snapshot.pixelHeight);
    element.getContext('2d', { willReadFrequently: true })?.putImageData(image, 0, 0);
  }, [snapshot]);

  // After a line is moved with the keyboard, the keyboard stays on it for the next step.
  useEffect(() => {
    const moved = refocus.current;
    if (!moved || !snapshot) return;
    refocus.current = null;
    const run = snapshot.runs.find(
      (other) => other.text === moved.text && Math.abs(other.x - moved.x) < 1 && Math.abs(other.y - moved.y) < 1,
    );
    if (run) container.current?.querySelector<HTMLElement>(`[data-run="${run.id}"]`)?.focus({ preventScroll: true });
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

  const adding = tool === 'add-text';

  /** Keeps a dragged line on its page. Distances are in CSS pixels. */
  const withinPage = (run: RunView, dx: number, dy: number) => ({
    dx: clamp(dx, -run.x, cssWidth - run.x - run.width),
    dy: clamp(dy, -run.y, cssHeight - run.y - run.height),
  });

  /** Moves a line in the PDF by a distance in CSS pixels. `from` is the page the line was read from. */
  const moveRun = async (from: PageSnapshot, run: RunView, dx: number, dy: number, background: string) => {
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
      setMoving(null);
      return false;
    }
    // The line stays where it was dropped while the PDF catches up.
    setMoving({ run, dx, dy, background, dropped: true });
    setBusy(true);
    onNotice(null);
    try {
      const result = await client.move(pageIndex, run.id, from.revision, dx / zoom, dy / zoom, zoom, pixelRatio);
      show(result.snapshot, zoom);
      onEdited(result.history);
      return true;
    } catch (error) {
      onNotice({ kind: 'error', text: describeMoveError(error) });
      onOutOfDate();
      return false;
    } finally {
      setBusy(false);
      setMoving(null);
    }
  };

  // A line can be dragged when nothing else is going on, and the page on screen is the one at this zoom.
  const idle = !busy && !editing && !draft && pending.length === 0 && !moving && snapshotZoom === zoom;
  const canMove = (run: RunView) => run.movable && idle;

  const startMoving = (run: RunView, event: ReactPointerEvent) => {
    if (event.button !== 0 || !snapshot || !idle) return;
    if (!run.movable) {
      // The line stays put, and the user is told why.
      const explain = () => onNotice({ kind: 'info', text: LINE_CANNOT_MOVE });
      trackDrag(event, { onMove: () => undefined, onDrop: explain, onCancel: () => undefined });
      return;
    }
    const from = snapshot;
    const background = sampleBackground(canvas.current, run, cssWidth);
    trackDrag(event, {
      onMove: (dx, dy) => setMoving({ run, ...withinPage(run, dx, dy), background, dropped: false }),
      onDrop: (dx, dy) => {
        const to = withinPage(run, dx, dy);
        void moveRun(from, run, to.dx, to.dy, background);
      },
      onCancel: () => setMoving(null),
    });
  };

  /** Alt and an arrow key move a line a step at a time. */
  const handleRunKeyDown = (run: RunView, event: KeyboardEvent) => {
    const arrow = ARROWS[event.key];
    if (!arrow || !event.altKey || !snapshot || !canMove(run)) return;
    event.preventDefault();
    const step = (event.shiftKey ? KEY_STEP_LARGE : KEY_STEP) * zoom;
    const to = withinPage(run, arrow[0] * step, arrow[1] * step);
    refocus.current = { text: run.text, x: run.x + to.dx, y: run.y + to.dy };
    void moveRun(snapshot, run, to.dx, to.dy, sampleBackground(canvas.current, run, cssWidth)).then((moved) => {
      if (!moved) refocus.current = null;
    });
  };

  /** Drags the text being typed to another place, by the handle beside it. */
  const startMovingDraft = (event: ReactPointerEvent) => {
    if (event.button !== 0 || !draft) return;
    const { id, x, baseline } = draft;
    // The text is kept whole on its page: its letters reach about a size above the baseline, and a little below.
    const moveTo = (dx: number, dy: number) =>
      setDraft((current) =>
        current?.id === id
          ? {
              ...current,
              x: clamp(x + dx / zoom, 0, size.width - textWidth(current.text, textStyle)),
              baseline: clamp(baseline + dy / zoom, textStyle.size, size.height - textStyle.size * 0.3),
            }
          : current,
      );
    trackDrag(event, { onMove: moveTo, onDrop: moveTo, onCancel: () => moveTo(0, 0) });
  };

  const addText = async (added: PendingText) => {
    setPending((current) => [...current, added]);
    try {
      const result = await client.addText(pageIndex, added.x, added.baseline, added.text, added.style, zoom, pixelRatio);
      show(result.snapshot, zoom);
      onEdited(result.history);
    } catch (error) {
      onNotice({ kind: 'error', text: describeAddError(error) });
      if (error instanceof PdfError && error.code === 'unsupported-characters') {
        // The page is untouched, so the text is handed back to be fixed, unless more is already being typed.
        setDraft((current) => current ?? { id: added.id, x: added.x, baseline: added.baseline, text: added.text });
      } else {
        onOutOfDate();
      }
    } finally {
      setPending((current) => current.filter((other) => other.id !== added.id));
    }
  };

  /** Hands the text being typed over to the PDF, or drops it if nothing was typed. */
  const finishDraft = () => {
    if (!draft) return;
    setDraft(null);
    if (draft.text.trim() === '') return;
    onNotice(null);
    void addText({ ...draft, style: textStyle });
  };

  // Putting the tool away finishes whatever was being typed with it.
  const finishWhenToolChanges = useRef(finishDraft);
  useEffect(() => {
    finishWhenToolChanges.current = finishDraft;
  });
  useEffect(() => {
    if (!adding) finishWhenToolChanges.current();
  }, [adding]);

  const handlePageClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!adding || !snapshot) return;
    // A click on a field, or on a line that is the editor's own, is not a request for new text.
    if (event.target instanceof Element && event.target.closest('.new-text, .run, .grip, .run-editor')) return;
    // Nor is the click that puts away a line being edited.
    if (pressedWhileEditing.current) return;
    if (snapshot.locked) {
      onNotice({ kind: 'error', text: PAGE_LOCKED_FOR_ADDING });
      return;
    }
    onNotice(null);
    const box = event.currentTarget.getBoundingClientRect();
    setDraft({
      id: nextNewTextId++,
      x: (event.clientX - box.left) / zoom,
      // The click marks the middle of the line, as the text cursor does.
      baseline: (event.clientY - box.top) / zoom + baselineBelowMiddle(textStyle),
      text: '',
    });
  };

  return (
    <div
      ref={container}
      id={pageElementId(pageIndex)}
      className={['page', adding && 'is-adding', moving && 'is-moving'].filter(Boolean).join(' ')}
      style={{ width: cssWidth, height: cssHeight }}
      aria-label={`Page ${pageIndex + 1} of ${pageCount}`}
      role="group"
      onPointerDownCapture={() => {
        pressedWhileEditing.current = editing !== null;
      }}
      onClick={handlePageClick}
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
              <Fragment key={run.id}>
                <button
                  type="button"
                  className={run.added ? 'run is-added' : 'run'}
                  style={{ left: run.x, top: run.y, width: run.width, height: run.height }}
                  data-run={run.id}
                  aria-label={`Edit text: ${run.text}`}
                  aria-keyshortcuts={run.movable ? 'Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight' : undefined}
                  // A finger on the text scrolls the page; the handle is what a finger drags.
                  onPointerDown={(event) => {
                    if (event.pointerType !== 'touch') startMoving(run, event);
                  }}
                  onKeyDown={(event) => handleRunKeyDown(run, event)}
                  onClick={() => startEditing(run)}
                />
                {run.movable && (
                  <span
                    className="grip run-grip"
                    style={{ left: run.x - GRIP_SIZE - GRIP_GAP, top: run.y + run.height / 2 }}
                    title="Drag to move"
                    aria-hidden="true"
                    // Keeps the press from selecting anything or taking the keyboard away.
                    onMouseDown={(event) => event.preventDefault()}
                    onPointerDown={(event) => startMoving(run, event)}
                  >
                    <DotsSixVerticalIcon size={14} weight="bold" />
                  </span>
                )}
              </Fragment>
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
          {moving && <RunGhost key={`${snapshot.revision}-${moving.run.id}`} page={canvas} {...moving} />}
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
      {pending.map((added) => (
        <NewTextEditor
          key={added.id}
          x={added.x * zoom}
          baseline={added.baseline * zoom}
          text={added.text}
          style={added.style}
          zoom={zoom}
          pending
        />
      ))}
      {draft && (
        <NewTextEditor
          key={draft.id}
          x={draft.x * zoom}
          baseline={draft.baseline * zoom}
          text={draft.text}
          style={textStyle}
          zoom={zoom}
          pending={false}
          onChange={(text) => setDraft((current) => (current?.id === draft.id ? { ...current, text } : current))}
          onFinish={finishDraft}
          onGrip={startMovingDraft}
          onCancel={() => {
            onNotice(null);
            setDraft(null);
          }}
        />
      )}
    </div>
  );
}
