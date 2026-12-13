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
import { DotsSixVerticalIcon, TrashIcon } from '@phosphor-icons/react';
import type { IncomingImage } from '../imageFiles.ts';
import { closestFontId, lineStyleOf, restyleBetween, type LineEdit, type LineStyle } from '../lineStyle.ts';
import {
  describeAddError,
  describeAddItemError,
  describeEdit,
  describeEditError,
  describeError,
  describeItemError,
  describeMoveError,
  describePenRefused,
  DRAG_TO_DRAW,
  ERASER_ONLY_DRAWINGS,
  LINE_CANNOT_MOVE,
  PAGE_LOCKED_FOR_ADDING,
  WHITEOUT_ONLY_HIDES,
  type Notice,
} from '../messages.ts';
import { PdfError, type PdfClient } from '../pdf/client.ts';
import { minLength, thinOut } from '../pdf/drawing.ts';
import type { HistoryState, ItemView, PageSize, PageSnapshot, RunView, TextStyle } from '../pdf/protocol.ts';
import { hasEnds, isBox, isStroked, type DrawKind, type ShapeKind } from '../pdf/shapeKinds.ts';
import {
  commonestColor,
  ERASER_SIZE,
  isDrawTool,
  isShapeTool,
  ITEM_NAMES,
  MIN_DRAWN_SIDE,
  MIN_OUTLINE_SIDE,
  PEN_TOLERANCE,
  STAMP_SIDE,
  type DrawnPick,
} from '../shapeTools.ts';
import type { Tool } from '../textTools.ts';
import {
  boxBetween,
  clearOf,
  CORNERS,
  MIN_SIDE,
  moveWithin,
  placeOnPage,
  resizeFreely,
  resizeFromCorner,
  type Box,
  type Corner,
} from './boxGeometry.ts';
import { trackDrag } from './drag.ts';
import { DrawingPreview } from './DrawingPreview.tsx';
import { DrawnGhost } from './DrawnGhost.tsx';
import { tip } from './tip.ts';
import { ItemGhost } from './ItemGhost.tsx';
import { NewTextEditor } from './NewTextEditor.tsx';
import { baselineBelowMiddle, textWidth } from './newTextStyle.ts';
import { pageElementId } from './pageElement.ts';
import { RunEditor } from './RunEditor.tsx';
import { RubberTrail } from './RubberTrail.tsx';
import { RunGhost } from './RunGhost.tsx';
import { ShapePreview } from './ShapePreview.tsx';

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
  /** The colour of a highlight, a tick or a cross put on the page, written as #rrggbb. */
  shapeColor: string;
  /** How thick the pen that draws is, in PDF points. */
  strokeWidth: number;
  /** The line being edited, on this page or another, with the look chosen for it in the toolbar. */
  lineEdit: LineEdit | null;
  /** Called when a line of this page starts being edited. */
  onLineEdit(edit: LineEdit): void;
  /** Called when the edit with this id is over, kept or not. */
  onLineEditEnd(id: number): void;
  /** Called when something drawn on this page is chosen, and again when how it looks changes. */
  onDrawnPick(pick: DrawnPick): void;
  /** Called when this page no longer has a drawing chosen. */
  onDrawnPickEnd(pageIndex: number): void;
  /** An image to put on this page, or null when there is none on its way. */
  incoming: IncomingImage | null;
  /** Called once the page has taken charge of the incoming image. */
  onIncomingTaken(): void;
  onNotice(notice: Notice | null): void;
  onEdited(history: HistoryState): void;
  /** Called when the pages on screen may no longer match the document. */
  onOutOfDate(): void;
}

interface Editing {
  /** Tells this edit from any other. The look chosen for it is held under the same number. */
  id: number;
  run: RunView;
  background: string;
  /** How the line looked when the edit began. */
  original: LineStyle;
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

/** An image or a shape being dragged to another place, or to another size. Boxes are in CSS pixels. */
interface ItemDrag {
  item: ItemView;
  to: Box;
  /** For a line or an arrow whose end is being dragged: x and y of where it starts, then of where it ends or points. */
  ends?: Ends;
  /** True once it has been let go and is being changed in the PDF. */
  dropped: boolean;
}

/** The two ends of a line or an arrow: x and y of where it starts, then of where it ends or points. */
type Ends = [number, number, number, number];

/**
 * Something on its way onto the page from the pen or a shape tool: being
 * drawn, or drawn and being added to the PDF. Its points are in PDF points,
 * x and y in turn, as a drawing is given to the PDF.
 */
interface NewDrawing {
  id: number;
  kind: DrawKind;
  color: string;
  width: number;
  points: number[];
}

/** A shape on its way onto the page: being drawn, or drawn and being added to the PDF. Its box is in PDF points. */
interface NewShape {
  id: number;
  kind: ShapeKind;
  color: string;
  box: Box;
}

/** Where the eraser has been rubbed, and is being rubbed out of the PDF: x and y in turn, in PDF points. */
interface PendingRub {
  id: number;
  points: number[];
}

/** An image that has been chosen and is being added to the PDF. Its box is in PDF points. */
interface PendingImage {
  id: number;
  url: string;
  box: Box;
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

/** How far from the middle of a line or an arrow the button that removes it stands, in CSS pixels, and how large the button is. */
const REMOVE_BUTTON_REACH = 34;
const REMOVE_BUTTON_SIZE = 32;
/** How closely the eraser's way is kept, in CSS pixels. The pointer reports more points than say where it went. */
const RUB_TOLERANCE = 0.5;

/** How close the button that removes an item may come to the top of its page before it goes below the item instead. */
const REMOVE_BUTTON_ROOM = 44;
/** The shortest side a tick or a cross can be dragged down to, in PDF points. */
const MIN_STAMP_SIDE = 6;
/** An item with a side shorter than this, in CSS pixels, has its handles set out from its corners, leaving it room to be taken hold of. */
const SMALL_ITEM_SIDE = 40;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

const toStyle = (box: Box) => ({ left: box.x, top: box.y, width: box.width, height: box.height });

const boxOf = (item: ItemView): Box => ({ x: item.x, y: item.y, width: item.width, height: item.height });

const scaled = (box: Box, by: number): Box => ({ x: box.x * by, y: box.y * by, width: box.width * by, height: box.height * by });

const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** Where a line from one point reaches when it is kept level, upright or at 45°: the nearest such direction, at the same length. */
function snapped(from: { x: number; y: number }, to: { x: number; y: number }): { x: number; y: number } {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const eighth = Math.PI / 4;
  const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / eighth) * eighth;
  return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
}

const sameBox = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) < 0.5 &&
  Math.abs(a.y - b.y) < 0.5 &&
  Math.abs(a.width - b.width) < 0.5 &&
  Math.abs(a.height - b.height) < 0.5;

let nextEditingId = 1;
let nextNewTextId = 1;
let nextNewShapeId = 1;
// Said once in a tab, the first time something is covered.
let saidWhiteoutOnlyHides = false;
// Said once in a tab, the first time the eraser is rubbed over something it leaves alone.
let saidEraserOnlyDrawings = false;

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

/** Finds the image or shape that differs between two versions of a page: one that appeared or moved, or failing that one that went. */
function findChangedItem(before: PageSnapshot, after: PageSnapshot): ItemView | undefined {
  const same = (a: ItemView, b: ItemView) => a.kind === b.kind && sameBox(a, b);
  return (
    after.items.find((item) => !before.items.some((other) => same(item, other))) ??
    before.items.find((item) => !after.items.some((other) => same(item, other)))
  );
}

/**
 * Reads the colour of the paper around a box of the page, for a whiteout to
 * take. It is the colour most of the box's edge has, so that a patch over a
 * word in a coloured band is the colour of the band. `box` is in PDF points.
 */
function samplePaper(canvas: HTMLCanvasElement | null, box: Box, pageWidth: number): string {
  const context = canvas?.getContext('2d', { willReadFrequently: true });
  if (!canvas || !context || canvas.width === 0 || canvas.height === 0) return '#ffffff';
  const scale = canvas.width / pageWidth;
  const left = clamp(Math.round(box.x * scale), 0, canvas.width - 1);
  const top = clamp(Math.round(box.y * scale), 0, canvas.height - 1);
  const right = clamp(Math.round((box.x + box.width) * scale) - 1, left, canvas.width - 1);
  const bottom = clamp(Math.round((box.y + box.height) * scale) - 1, top, canvas.height - 1);
  const width = right - left + 1;
  const height = bottom - top + 1;
  // The four edges of the box, each one pixel thick.
  const strips = [
    context.getImageData(left, top, width, 1).data,
    context.getImageData(left, bottom, width, 1).data,
    context.getImageData(left, top, 1, height).data,
    context.getImageData(right, top, 1, height).data,
  ];
  const edge = new Uint8ClampedArray(strips.reduce((total, strip) => total + strip.length, 0));
  let offset = 0;
  for (const strip of strips) {
    edge.set(strip, offset);
    offset += strip.length;
  }
  return commonestColor(edge);
}

/** Scrolls the window so that a line, an image or a shape of the page is visible, if it is not already. */
function scrollToRun(page: HTMLElement, run: { y: number; height: number }): void {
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
  shapeColor,
  strokeWidth,
  lineEdit,
  onLineEdit,
  onLineEditEnd,
  onDrawnPick,
  onDrawnPickEnd,
  incoming,
  onIncomingTaken,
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
  const [selectedItem, setSelectedItem] = useState<number | null>(null);
  const [itemDrag, setItemDrag] = useState<ItemDrag | null>(null);
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  // A whiteout or a highlight being drawn, and the shapes that have been drawn and are being added to the PDF.
  const [drawing, setDrawing] = useState<NewShape | null>(null);
  const [pendingShapes, setPendingShapes] = useState<NewShape[]>([]);
  // The same for what the pen and the shape tools draw.
  const [sketch, setSketch] = useState<NewDrawing | null>(null);
  const [pendingDrawings, setPendingDrawings] = useState<NewDrawing[]>([]);
  // Where the eraser is being rubbed, in PDF points, and the rubs that are being taken out of the PDF.
  const [rub, setRub] = useState<number[] | null>(null);
  const [pendingRubs, setPendingRubs] = useState<PendingRub[]>([]);
  const refocus = useRef<MovedLine | null>(null);
  // The image to put the keyboard on once the page shows it, and the last incoming image taken in hand.
  const focusItem = useRef<number | null>(null);
  const takenIncoming = useRef(0);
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
        // So does the choice of image or shape: after an undo the same number may be another one.
        setSelectedItem(null);
        if (previous && changedByLatestStep && container.current) {
          const changed = findChangedRun(previous, loaded) ?? findChangedItem(previous, loaded);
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

  // An image that has just been added gets the keyboard, so that Delete and the arrow keys work on it at once.
  useEffect(() => {
    const id = focusItem.current;
    if (id === null || !snapshot) return;
    focusItem.current = null;
    container.current?.querySelector<HTMLElement>(`[data-item="${id}"]`)?.focus({ preventScroll: true });
  }, [snapshot]);

  // A press anywhere but on the chosen image or shape, or its handles, lets go of it. So does the keyboard moving on.
  useEffect(() => {
    if (selectedItem === null) return;
    const letGoElsewhere = ({ target }: Event) => {
      const onItem = target instanceof Element && container.current?.contains(target) && target.closest('[data-item-ui]');
      // The pen and the colours in the toolbar are a chosen drawing's to use, so going to them keeps hold of it.
      const onItsLook =
        target instanceof Element &&
        target.closest('.text-style') !== null &&
        shown.current?.items[selectedItem]?.draw !== undefined;
      if (!onItem && !onItsLook) setSelectedItem(null);
    };
    window.addEventListener('pointerdown', letGoElsewhere, true);
    window.addEventListener('focusin', letGoElsewhere, true);
    return () => {
      window.removeEventListener('pointerdown', letGoElsewhere, true);
      window.removeEventListener('focusin', letGoElsewhere, true);
    };
  }, [selectedItem]);

  const startEditing = (run: RunView) => {
    if (busy) return;
    onNotice(null);
    const id = nextEditingId++;
    const original = lineStyleOf(run, snapshotZoom);
    // The line's position belongs to the snapshot, so the page width must be the snapshot's too.
    setEditing({ id, run, background: sampleBackground(canvas.current, run, size.width * snapshotZoom), original });
    // The toolbar shows how the line looks from here on, and is where that is changed.
    onLineEdit({ id, original, style: original, closestFontId: closestFontId(run) });
  };

  // The look the toolbar holds for the line being edited here. Until it arrives, the line looks as it did.
  const editingId = editing?.id ?? null;
  const editingStyle = editing ? (lineEdit?.id === editing.id ? lineEdit.style : editing.original) : null;
  // However the edit ends, the toolbar is told, so that it goes back to what it showed before.
  useEffect(() => {
    if (editingId === null) return;
    return () => onLineEditEnd(editingId);
  }, [editingId, onLineEditEnd]);

  const commit = async (text: string) => {
    if (!snapshot || !editing || !editingStyle) return;
    const restyle = restyleBetween(editing.original, editingStyle);
    setBusy(true);
    try {
      const result = await client.edit(pageIndex, editing.run.id, snapshot.revision, text, restyle, zoom, pixelRatio);
      show(result.snapshot, zoom);
      setEditing(null);
      onEdited(result.history);
      onNotice(describeEdit(result.summary));
    } catch (error) {
      onNotice({ kind: 'error', text: describeEditError(error, restyle?.font !== undefined) });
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
  const shapeTool = isShapeTool(tool) ? tool : null;
  const drawTool = isDrawTool(tool) ? tool : null;
  const erasing = tool === 'eraser';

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

  // A line, an image or a shape can be dragged when nothing else is going on, and the page on screen is the one at this zoom.
  const idle =
    !busy &&
    !editing &&
    !draft &&
    pending.length === 0 &&
    !moving &&
    !itemDrag &&
    pendingImages.length === 0 &&
    pendingShapes.length === 0 &&
    pendingDrawings.length === 0 &&
    pendingRubs.length === 0 &&
    snapshotZoom === zoom;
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

  const pageBox = { width: cssWidth, height: cssHeight };

  /** Makes an image or a shape fill another box of the page, in the PDF. `from` is the page it was read from. */
  const changeItem = async (from: PageSnapshot, item: ItemView, to: Box, dragged: boolean) => {
    if (sameBox(to, item)) {
      setItemDrag(null);
      return;
    }
    // After a drag it stays where it was dropped while the PDF catches up.
    if (dragged) setItemDrag({ item, to, dropped: true });
    setBusy(true);
    onNotice(null);
    try {
      const result = await client.moveItem(pageIndex, item.id, from.revision, scaled(to, 1 / zoom), zoom, pixelRatio);
      show(result.snapshot, zoom);
      onEdited(result.history);
    } catch (error) {
      onNotice({ kind: 'error', text: describeItemError(error, ITEM_NAMES[item.kind]) });
      onOutOfDate();
    } finally {
      setBusy(false);
      setItemDrag(null);
    }
  };

  const startMovingItem = (item: ItemView, event: ReactPointerEvent) => {
    if (event.button !== 0 || !snapshot) return;
    // A finger on an image or a shape scrolls the page, until it has been chosen with a tap.
    if (event.pointerType === 'touch' && selectedItem !== item.id) return;
    setSelectedItem(item.id);
    if (!idle) return;
    const from = snapshot;
    const box = boxOf(item);
    trackDrag(event, {
      onMove: (dx, dy) => setItemDrag({ item, to: moveWithin(box, dx, dy, pageBox), dropped: false }),
      onDrop: (dx, dy) => void changeItem(from, item, moveWithin(box, dx, dy, pageBox), true),
      onCancel: () => setItemDrag(null),
    });
  };

  const startResizingItem = (item: ItemView, corner: Corner, event: ReactPointerEvent) => {
    if (event.button !== 0 || !snapshot || !idle) return;
    const from = snapshot;
    const box = boxOf(item);
    // A whiteout, a highlight, a box and a circle are stretched to any proportions. An image, a tick, a cross
    // and a freehand line keep theirs.
    const free = isBox(item.kind) || item.kind === 'rect' || item.kind === 'ellipse';
    // What is drawn can be no smaller than its pen, and a freehand line may be that thin already.
    const least = item.draw
      ? Math.min(item.draw.width + MIN_DRAWN_SIDE * zoom, Math.max(item.draw.width, Math.min(box.width, box.height)))
      : item.kind === 'image'
        ? MIN_SIDE
        : MIN_STAMP_SIDE * zoom;
    const resized = (dx: number, dy: number) =>
      free
        ? resizeFreely(box, corner, dx, dy, pageBox, item.draw ? least : MIN_DRAWN_SIDE * zoom)
        : resizeFromCorner(box, corner, dx, dy, pageBox, least);
    trackDrag(event, {
      onMove: (dx, dy) => setItemDrag({ item, to: resized(dx, dy), dropped: false }),
      onDrop: (dx, dy) => void changeItem(from, item, resized(dx, dy), true),
      onCancel: () => setItemDrag(null),
    });
  };

  /** Moves the ends of a line or an arrow, in the PDF. `ends` is in CSS pixels. */
  const changeEnds = async (from: PageSnapshot, item: ItemView, ends: Ends) => {
    const was = item.draw?.ends;
    if (!was || ends.every((value, index) => Math.abs(value - was[index]) < 0.5)) {
      setItemDrag(null);
      return;
    }
    setItemDrag({ item, to: boxOf(item), ends, dropped: true });
    setBusy(true);
    onNotice(null);
    try {
      const inPoints = ends.map((value) => value / zoom) as Ends;
      const result = await client.moveItemEnds(pageIndex, item.id, from.revision, inPoints, zoom, pixelRatio);
      show(result.snapshot, zoom);
      onEdited(result.history);
    } catch (error) {
      onNotice({ kind: 'error', text: describeItemError(error, ITEM_NAMES[item.kind]) });
      onOutOfDate();
    } finally {
      setBusy(false);
      setItemDrag(null);
    }
  };

  /** Drags one end of a line or an arrow: the start when `which` is 0, the far end when it is 1. */
  const startMovingEnd = (item: ItemView, which: 0 | 1, event: ReactPointerEvent) => {
    const draw = item.draw;
    if (event.button !== 0 || !snapshot || !idle || !draw?.ends) return;
    const from = snapshot;
    const was = draw.ends;
    const half = draw.width / 2;
    const least = minLength(draw.width / zoom) * zoom;
    const moved = (dx: number, dy: number, shift: boolean): Ends => {
      const fixed = { x: was[which === 0 ? 2 : 0], y: was[which === 0 ? 3 : 1] };
      let end = { x: was[which * 2] + dx, y: was[which * 2 + 1] + dy };
      // With Shift, the line is kept level, upright or at 45°.
      if (shift) end = snapped(fixed, end);
      // The ink stays on the page: the pen reaches half its thickness past the end.
      end = { x: clamp(end.x, half, cssWidth - half), y: clamp(end.y, half, cssHeight - half) };
      // An end dragged onto the other is held off it, so there is still a line.
      const length = Math.hypot(end.x - fixed.x, end.y - fixed.y);
      if (length < least) {
        const along = length < 1e-6 ? { x: 1, y: 0 } : { x: (end.x - fixed.x) / length, y: (end.y - fixed.y) / length };
        end = { x: fixed.x + along.x * least, y: fixed.y + along.y * least };
      }
      return which === 0 ? [end.x, end.y, fixed.x, fixed.y] : [fixed.x, fixed.y, end.x, end.y];
    };
    trackDrag(event, {
      onMove: (dx, dy, shift) => setItemDrag({ item, to: boxOf(item), ends: moved(dx, dy, shift), dropped: false }),
      onDrop: (dx, dy, shift) => void changeEnds(from, item, moved(dx, dy, shift)),
      onCancel: () => setItemDrag(null),
    });
  };

  const removeItem = async (item: ItemView) => {
    if (!snapshot || !idle) return;
    setBusy(true);
    onNotice(null);
    try {
      const result = await client.removeItem(pageIndex, item.id, snapshot.revision, zoom, pixelRatio);
      show(result.snapshot, zoom);
      onEdited(result.history);
      setSelectedItem(null);
    } catch (error) {
      onNotice({ kind: 'error', text: describeItemError(error, ITEM_NAMES[item.kind]) });
      onOutOfDate();
    } finally {
      setBusy(false);
    }
  };

  /** Gives something drawn another colour, another thickness of pen, or both, in the PDF. */
  const restyleItem = async (item: ItemView, change: { color?: string; width?: number }) => {
    const draw = item.draw;
    if (!snapshot || !idle || !draw) return;
    const look = {
      ...(change.color !== undefined && change.color !== draw.color && { color: change.color }),
      ...(change.width !== undefined && change.width !== draw.pen && { width: change.width }),
    };
    if (look.color === undefined && look.width === undefined) return;
    setBusy(true);
    onNotice(null);
    try {
      const result = await client.restyleItem(pageIndex, item.id, snapshot.revision, look, zoom, pixelRatio);
      show(result.snapshot, zoom);
      onEdited(result.history);
    } catch (error) {
      const refused = describePenRefused(error, ITEM_NAMES[item.kind]);
      onNotice({ kind: 'error', text: refused ?? describeItemError(error, ITEM_NAMES[item.kind]) });
      // A pen that was turned away left the page as it is on screen. After anything else it is read again.
      if (!refused) onOutOfDate();
    } finally {
      setBusy(false);
    }
  };

  // The drawing in hand is made known to the toolbar, which shows its pen and its colour, and changes them.
  const pickedItem =
    tool === 'edit-text' && selectedItem !== null && snapshot && !snapshot.locked ? snapshot.items[selectedItem] : undefined;
  const restylePicked = (change: { color?: string; width?: number }) => {
    if (pickedItem) void restyleItem(pickedItem, change);
  };
  const restyleLatest = useRef(restylePicked);
  useEffect(() => {
    restyleLatest.current = restylePicked;
  });
  const pickedName = pickedItem?.draw ? ITEM_NAMES[pickedItem.kind] : null;
  const pickedColor = pickedItem?.draw?.color ?? null;
  const pickedPen = pickedItem?.draw?.pen ?? null;
  useEffect(() => {
    if (pickedName === null || pickedColor === null || pickedPen === null) return;
    onDrawnPick({
      pageIndex,
      name: pickedName,
      color: pickedColor,
      width: pickedPen,
      restyle: (change) => restyleLatest.current(change),
    });
    return () => onDrawnPickEnd(pageIndex);
  }, [pickedName, pickedColor, pickedPen, pageIndex, onDrawnPick, onDrawnPickEnd]);

  /** The arrow keys move the image or shape in hand a step at a time, Delete removes it, and Esc lets go of it. */
  const handleItemKeyDown = (item: ItemView, event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      setSelectedItem(null);
      event.currentTarget.blur();
      return;
    }
    if (!snapshot || !idle) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      void removeItem(item);
      return;
    }
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const step = (event.shiftKey ? KEY_STEP_LARGE : KEY_STEP) * zoom;
    void changeItem(snapshot, item, moveWithin(boxOf(item), arrow[0] * step, arrow[1] * step, pageBox), false);
  };

  /** Puts a new image on the page: at its own size if there is room, around the spot asked for. */
  const addImage = async ({ id, image, centre }: IncomingImage) => {
    // What is already here is measured as shown, and the new image in PDF points.
    const others = (snapshot?.items ?? []).map((other) => scaled(boxOf(other), 1 / snapshotZoom));
    const box = clearOf(placeOnPage(image, size, centre), others, size);
    setPendingImages((current) => [...current, { id, url: image.url, box }]);
    onNotice(null);
    try {
      const result = await client.addImage(pageIndex, image.payload, box, zoom, pixelRatio);
      show(result.snapshot, zoom);
      onEdited(result.history);
      // The newest image is drawn last, and is left chosen, ready to be dragged into place.
      const added = result.snapshot.items.length - 1;
      setSelectedItem(added);
      focusItem.current = added;
    } catch (error) {
      onNotice({ kind: 'error', text: describeAddItemError(error) });
      onOutOfDate();
    } finally {
      setPendingImages((current) => current.filter((other) => other.id !== id));
      URL.revokeObjectURL(image.url);
    }
  };

  // An image sent to this page is taken in hand once, however often the page is drawn in the meantime.
  const addIncoming = useRef(addImage);
  useEffect(() => {
    addIncoming.current = addImage;
  });
  useEffect(() => {
    if (!incoming || incoming.id === takenIncoming.current) return;
    takenIncoming.current = incoming.id;
    onIncomingTaken();
    void addIncoming.current(incoming);
  }, [incoming, onIncomingTaken]);

  /** Puts a shape on the page, in the PDF. `box` is in PDF points. Several can be on their way at once. */
  const addShape = async (kind: ShapeKind, color: string, box: Box) => {
    const id = nextNewShapeId++;
    setPendingShapes((current) => [...current, { id, kind, color, box }]);
    onNotice(null);
    try {
      const result = await client.addShape(pageIndex, kind, color, box, zoom, pixelRatio);
      show(result.snapshot, zoom);
      onEdited(result.history);
      if (kind === 'whiteout' && !saidWhiteoutOnlyHides) {
        saidWhiteoutOnlyHides = true;
        onNotice({ kind: 'info', text: WHITEOUT_ONLY_HIDES });
      }
    } catch (error) {
      onNotice({ kind: 'error', text: describeAddItemError(error) });
      onOutOfDate();
    } finally {
      setPendingShapes((current) => current.filter((other) => other.id !== id));
    }
  };

  /** Draws on the page, in the PDF. Several drawings can be on their way at once, as when writing by hand. */
  const addDrawing = async (drawn: NewDrawing) => {
    setPendingDrawings((current) => [...current, drawn]);
    onNotice(null);
    try {
      const { kind, color, width, points } = drawn;
      const result = await client.addDrawing(pageIndex, kind, color, width, points, zoom, pixelRatio);
      show(result.snapshot, zoom);
      onEdited(result.history);
    } catch (error) {
      onNotice({ kind: 'error', text: describeAddItemError(error) });
      onOutOfDate();
    } finally {
      setPendingDrawings((current) => current.filter((other) => other.id !== drawn.id));
    }
  };

  /** Where on the page a press or a click fell, in PDF points from the page's top-left corner. */
  const pointOnPage = (event: { clientX: number; clientY: number; currentTarget: Element }) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - box.left) / zoom, y: (event.clientY - box.top) / zoom };
  };

  /** With the pen or a shape tool in hand, a drag across the page draws with it. */
  const startSketching = (kind: DrawKind, event: ReactPointerEvent<HTMLDivElement>) => {
    const id = nextNewShapeId++;
    const color = shapeColor;
    const width = strokeWidth;
    // The ink stays on the page: the pen reaches half its thickness past each point.
    const half = width / 2;
    const onPage = (point: { x: number; y: number }) => ({
      x: clamp(point.x, half, size.width - half),
      y: clamp(point.y, half, size.height - half),
    });
    const from = onPage(pointOnPage(event));
    const trail = [from.x, from.y];

    const drawn = (dx: number, dy: number, shift: boolean): NewDrawing => {
      let to = { x: from.x + dx / zoom, y: from.y + dy / zoom };
      if (kind === 'pen') {
        const { x, y } = onPage(to);
        // The pointer says where it is more often than it moves.
        if (x !== trail[trail.length - 2] || y !== trail[trail.length - 1]) trail.push(x, y);
        return { id, kind, color, width, points: [...trail] };
      }
      if (hasEnds(kind)) {
        // With Shift, a line is kept level, upright or at 45°.
        if (shift) to = snapped(from, to);
        to = onPage(to);
        return { id, kind, color, width, points: [from.x, from.y, to.x, to.y] };
      }
      // With Shift, a box is a square and a circle is round: as wide as it is tall, by the longer of the two.
      if (shift) {
        const side = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
        to = { x: from.x + Math.sign(to.x - from.x || 1) * side, y: from.y + Math.sign(to.y - from.y || 1) * side };
      }
      // Worked out within the part of the page the middle of the pen may go, which is half a pen in from each edge.
      const inner = { width: size.width - width, height: size.height - width };
      const inset = (point: { x: number; y: number }) => ({ x: point.x - half, y: point.y - half });
      const box = boxBetween(inset(from), inset(to), inner, MIN_OUTLINE_SIDE);
      return {
        id,
        kind,
        color,
        width,
        points: [box.x + half, box.y + half, box.x + box.width + half, box.y + box.height + half],
      };
    };

    trackDrag(event, {
      onMove: (dx, dy, shift) => setSketch(drawn(dx, dy, shift)),
      onDrop: (dx, dy, shift) => {
        setSketch(null);
        const sketched = drawn(dx, dy, shift);
        if (kind === 'pen') {
          // The points are thinned out to what the line needs, as finely as the screen showed it.
          void addDrawing({ ...sketched, points: thinOut(sketched.points, PEN_TOLERANCE / zoom) });
          return;
        }
        if (hasEnds(kind)) {
          const [x1, y1, x2, y2] = sketched.points;
          if (Math.hypot(x2 - x1, y2 - y1) < minLength(width)) {
            onNotice({ kind: 'info', text: DRAG_TO_DRAW[kind] });
            return;
          }
        }
        void addDrawing(sketched);
      },
      onCancel: () => setSketch(null),
    });
  };

  /** Rubs out what was drawn where the eraser went, in the PDF. `points` are in PDF points. Several rubs can be on their way at once. */
  const erase = async (points: number[]) => {
    if (!snapshot) return;
    const id = nextNewShapeId++;
    setPendingRubs((current) => [...current, { id, points }]);
    onNotice(null);
    // Whether it went over something else that was added, or over text: things it does not take away.
    const over = (box: Box) =>
      points.some(
        (value, index) =>
          index % 2 === 0 &&
          value * snapshotZoom >= box.x &&
          value * snapshotZoom <= box.x + box.width &&
          points[index + 1] * snapshotZoom >= box.y &&
          points[index + 1] * snapshotZoom <= box.y + box.height,
      );
    const overSomethingElse = snapshot.items.some((item) => !item.draw && over(boxOf(item))) || snapshot.runs.some(over);
    try {
      const result = await client.erase(pageIndex, points, ERASER_SIZE / 2 / zoom, zoom, pixelRatio);
      if (result.erased > 0) {
        show(result.snapshot, zoom);
        onEdited(result.history);
      } else if (overSomethingElse && !saidEraserOnlyDrawings) {
        saidEraserOnlyDrawings = true;
        onNotice({ kind: 'info', text: ERASER_ONLY_DRAWINGS });
      }
    } catch (error) {
      onNotice({ kind: 'error', text: describeItemError(error, 'drawing') });
      onOutOfDate();
    } finally {
      setPendingRubs((current) => current.filter((other) => other.id !== id));
    }
  };

  /** With the eraser in hand, a drag across the page rubs out what was drawn under it. */
  const startRubbing = (event: ReactPointerEvent<HTMLDivElement>) => {
    const from = pointOnPage(event);
    const trail = [from.x, from.y];
    const rubbed = (dx: number, dy: number) => {
      const x = from.x + dx / zoom;
      const y = from.y + dy / zoom;
      if (x !== trail[trail.length - 2] || y !== trail[trail.length - 1]) trail.push(x, y);
      return [...trail];
    };
    trackDrag(event, {
      onMove: (dx, dy) => setRub(rubbed(dx, dy)),
      onDrop: (dx, dy) => {
        setRub(null);
        void erase(thinOut(rubbed(dx, dy), RUB_TOLERANCE / zoom));
      },
      onCancel: () => setRub(null),
    });
  };

  /** With the whiteout or the highlighter in hand, a drag across the page draws a box of it. */
  const startDrawing = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !snapshot || snapshot.locked) return;
    if (erasing) {
      startRubbing(event);
      return;
    }
    if (drawTool) {
      startSketching(drawTool, event);
      return;
    }
    if (!shapeTool || !isBox(shapeTool)) return;
    const kind = shapeTool;
    const id = nextNewShapeId++;
    const from = pointOnPage(event);
    const drawn = (dx: number, dy: number): NewShape => {
      const box = boxBetween(from, { x: from.x + dx / zoom, y: from.y + dy / zoom }, size, MIN_DRAWN_SIDE);
      // A whiteout is the colour of the paper it is laid on.
      const color = kind === 'whiteout' ? samplePaper(canvas.current, box, size.width) : shapeColor;
      return { id, kind, color, box };
    };
    trackDrag(event, {
      onMove: (dx, dy) => setDrawing(drawn(dx, dy)),
      onDrop: (dx, dy) => {
        setDrawing(null);
        const shape = drawn(dx, dy);
        void addShape(shape.kind, shape.color, shape.box);
      },
      onCancel: () => setDrawing(null),
    });
  };

  /** A click puts down a tick or a cross, centred where it fell. With the other two it only says how they are used. */
  const handleDrawClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!snapshot || !(shapeTool || drawTool || erasing)) return;
    if (erasing) {
      // The eraser pressed and lifted rubs out what is under it. A page that is locked shows nothing to rub.
      if (!snapshot.locked) {
        const { x, y } = pointOnPage(event);
        void erase([x, y]);
      }
      return;
    }
    if (snapshot.locked) {
      onNotice({ kind: 'error', text: PAGE_LOCKED_FOR_ADDING });
      return;
    }
    if (drawTool === 'pen') {
      // The pen pressed and lifted leaves a dot, as for the dot of an i.
      const half = strokeWidth / 2;
      const { x, y } = pointOnPage(event);
      void addDrawing({
        id: nextNewShapeId++,
        kind: 'pen',
        color: shapeColor,
        width: strokeWidth,
        points: [clamp(x, half, size.width - half), clamp(y, half, size.height - half)],
      });
      return;
    }
    if (drawTool) {
      onNotice({ kind: 'info', text: DRAG_TO_DRAW[drawTool] });
      return;
    }
    if (!shapeTool) return;
    if (!isStroked(shapeTool)) {
      onNotice({ kind: 'info', text: DRAG_TO_DRAW[shapeTool] });
      return;
    }
    const side = { width: STAMP_SIDE, height: STAMP_SIDE };
    void addShape(shapeTool, shapeColor, placeOnPage(side, size, pointOnPage(event)));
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

  /**
   * Where the button that removes a line or an arrow goes: off the middle of
   * it, at right angles, above it where there is room. Its ends have handles
   * on them, and a corner of its box may be one of its ends. Measured from
   * the corner of the item's box, in CSS pixels.
   */
  const besideLine = (ends: Ends, box: Box) => {
    const [x1, y1, x2, y2] = ends;
    const length = Math.hypot(x2 - x1, y2 - y1) || 1;
    const middle = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    // At right angles to the line: upwards, or to the right of one that stands upright.
    let across = { x: (y2 - y1) / length, y: -(x2 - x1) / length };
    if (across.y > 1e-6 || (Math.abs(across.y) <= 1e-6 && across.x < 0)) across = { x: -across.x, y: -across.y };
    const half = REMOVE_BUTTON_SIZE / 2;
    const at = (side: 1 | -1) => ({
      x: middle.x + across.x * REMOVE_BUTTON_REACH * side,
      y: middle.y + across.y * REMOVE_BUTTON_REACH * side,
    });
    let centre = at(1);
    // Where that would take it off the page, or under the toolbar's side of it, it goes on the other side.
    if (centre.y < REMOVE_BUTTON_ROOM - half || centre.x < half || centre.x > cssWidth - half) centre = at(-1);
    return { left: centre.x - half - box.x, top: centre.y - half - box.y };
  };

  /**
   * Which layer a line, an image or a shape is on: a line that an image is
   * drawn over lies under that image for the pointer too, and a line written
   * across an image lies over it. A page with nothing added has only the one layer.
   */
  const layerOf = (order: number): number =>
    (snapshot?.items.filter((item) => item.order < order).length ?? 0) * 2;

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
      className={[
        'page',
        adding && 'is-adding',
        (shapeTool || drawTool || erasing) && 'is-drawing',
        (moving || itemDrag) && 'is-moving',
      ]
        .filter(Boolean)
        .join(' ')}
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
                  style={{ left: run.x, top: run.y, width: run.width, height: run.height, zIndex: layerOf(run.order) || undefined }}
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
                    {...tip('Drag to move')}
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
          {!snapshot.locked &&
            snapshot.items.map((item) => {
              // Only the tool that edits and moves takes hold of an item, so with any other none is shown as chosen.
              const selected = tool === 'edit-text' && selectedItem === item.id;
              const dragged = itemDrag?.item.id === item.id;
              const box = boxOf(item);
              const small = Math.min(box.width, box.height) < SMALL_ITEM_SIDE;
              const name = ITEM_NAMES[item.kind];
              // Counted among its own kind: the second tick on a page is "Tick 2".
              const number = snapshot.items.filter((other) => other.kind === item.kind && other.id <= item.id).length;
              return (
                <Fragment key={`item-${item.id}`}>
                  <div
                    className={[
                      'item',
                      selected && 'is-selected',
                      dragged && 'is-dragged',
                      small && 'is-small',
                      item.draw && 'is-drawn',
                      item.draw?.ends && 'has-ends',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    style={{ ...toStyle(box), zIndex: layerOf(item.order) + 1 }}
                    role="button"
                    tabIndex={0}
                    data-item={item.id}
                    data-kind={item.kind}
                    data-item-ui=""
                    aria-label={`${capitalised(name)} ${number} on this page. Drag it to move it.`}
                    aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Delete"
                    onPointerDown={(event) => startMovingItem(item, event)}
                    onClick={() => setSelectedItem(item.id)}
                    onFocus={() => setSelectedItem(item.id)}
                    onKeyDown={(event) => handleItemKeyDown(item, event)}
                  >
                    {/* Something drawn is taken hold of by its line alone, so that what its box takes in can still be reached. */}
                    {item.draw && (
                      <svg className="item-line" style={{ left: -box.x, top: -box.y }} aria-hidden="true">
                        <path d={item.draw.path} strokeWidth={Math.max(item.draw.width + 10, 16)} />
                      </svg>
                    )}
                  </div>
                  {selected && !itemDrag && (
                    <div
                      // A line or an arrow has its handles on its very ends, however small the box it lies in.
                      className={small && !item.draw?.ends ? 'item-controls is-small' : 'item-controls'}
                      style={toStyle(box)}
                      data-item-ui=""
                    >
                      {item.draw?.ends
                        ? // A line or an arrow has a handle on each end, which is dragged to where the end should be.
                          ([0, 1] as const).map((which) => (
                            <span
                              key={which}
                              className="item-handle is-end"
                              style={{
                                left: item.draw!.ends![which * 2] - box.x,
                                top: item.draw!.ends![which * 2 + 1] - box.y,
                              }}
                              aria-hidden="true"
                              // Keeps the press from taking the keyboard away from the item.
                              onMouseDown={(event) => event.preventDefault()}
                              onPointerDown={(event) => startMovingEnd(item, which, event)}
                            />
                          ))
                        : CORNERS.map((corner) => (
                            <span
                              key={corner}
                              className={`item-handle is-${corner}`}
                              aria-hidden="true"
                              // Keeps the press from taking the keyboard away from the item.
                              onMouseDown={(event) => event.preventDefault()}
                              onPointerDown={(event) => startResizingItem(item, corner, event)}
                            />
                          ))}
                      <button
                        type="button"
                        className={
                          item.draw?.ends
                            ? 'item-remove is-beside'
                            : item.y < REMOVE_BUTTON_ROOM
                              ? 'item-remove is-below'
                              : 'item-remove'
                        }
                        // Beside a line or an arrow it stands off the middle, clear of the handles on the ends.
                        style={item.draw?.ends ? besideLine(item.draw.ends, box) : undefined}
                        aria-label={`Remove ${name}`}
                        {...tip(`Remove ${name} (Delete)`)}
                        // On the far side of the button from the item, so the tip does not lie on what is to be removed.
                        data-tip-side={item.y < REMOVE_BUTTON_ROOM ? undefined : 'above'}
                        disabled={busy}
                        onClick={() => void removeItem(item)}
                      >
                        <TrashIcon size={16} weight="bold" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </Fragment>
              );
            })}
          {itemDrag &&
            (itemDrag.item.draw ? (
              <DrawnGhost
                key={`${snapshot.revision}-item-${itemDrag.item.id}`}
                item={itemDrag.item}
                to={itemDrag.to}
                ends={itemDrag.ends}
                dropped={itemDrag.dropped}
              />
            ) : (
              <ItemGhost
                key={`${snapshot.revision}-item-${itemDrag.item.id}`}
                page={canvas}
                from={boxOf(itemDrag.item)}
                to={itemDrag.to}
                dropped={itemDrag.dropped}
              />
            ))}
          {moving && <RunGhost key={`${snapshot.revision}-${moving.run.id}`} page={canvas} {...moving} />}
          {editing && (
            <RunEditor
              key={`${snapshot.revision}-${editing.run.id}`}
              run={editing.run}
              background={editing.background}
              original={editing.original}
              style={editingStyle ?? editing.original}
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
      {pendingImages.map((added) => (
        <img key={added.id} className="image-pending" src={added.url} alt="" style={toStyle(scaled(added.box, zoom))} />
      ))}
      {pendingShapes.map((added) => (
        <ShapePreview key={added.id} kind={added.kind} color={added.color} box={scaled(added.box, zoom)} pending />
      ))}
      {drawing && <ShapePreview kind={drawing.kind} color={drawing.color} box={scaled(drawing.box, zoom)} />}
      {pendingDrawings.map(({ id, ...added }) => (
        <DrawingPreview key={id} {...added} zoom={zoom} pending />
      ))}
      {sketch && (
        <DrawingPreview kind={sketch.kind} color={sketch.color} width={sketch.width} points={sketch.points} zoom={zoom} />
      )}
      {pendingRubs.map((rubbed) => (
        <RubberTrail key={rubbed.id} points={rubbed.points} zoom={zoom} />
      ))}
      {rub && <RubberTrail points={rub} zoom={zoom} />}
      {/* With a shape tool, the pen or the eraser in hand the whole page is for drawing on: nothing under this takes the pointer. */}
      {(shapeTool || drawTool || erasing) && snapshot && (
        <div
          className={`draw-layer is-${shapeTool ?? drawTool ?? 'eraser'}`}
          // Keeps the drag from selecting text elsewhere on the screen.
          onMouseDown={(event) => event.preventDefault()}
          onPointerDown={startDrawing}
          onClick={handleDrawClick}
        />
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
