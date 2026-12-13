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
import {
  describeAddError,
  describeAddImageError,
  describeEdit,
  describeError,
  describeImageError,
  describeMoveError,
  LINE_CANNOT_MOVE,
  PAGE_LOCKED_FOR_ADDING,
  type Notice,
} from '../messages.ts';
import { PdfError, type PdfClient } from '../pdf/client.ts';
import type { HistoryState, ImageView, PageSize, PageSnapshot, RunView, TextStyle } from '../pdf/protocol.ts';
import type { Tool } from '../textTools.ts';
import { trackDrag } from './drag.ts';
import { ImageGhost } from './ImageGhost.tsx';
import {
  clearOf,
  CORNERS,
  MIN_SIDE,
  moveWithin,
  placeOnPage,
  resizeFromCorner,
  type Box,
  type Corner,
} from './imageGeometry.ts';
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

/** An image being dragged to another place, or to another size. Boxes are in CSS pixels. */
interface ImageDrag {
  image: ImageView;
  to: Box;
  /** True once the image has been let go and is being changed in the PDF. */
  dropped: boolean;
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

/** How close the button that removes an image may come to the top of its page before it goes below the image instead. */
const REMOVE_BUTTON_ROOM = 44;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

const toStyle = (box: Box) => ({ left: box.x, top: box.y, width: box.width, height: box.height });

const boxOf = (image: ImageView): Box => ({ x: image.x, y: image.y, width: image.width, height: image.height });

const sameBox = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) < 0.5 &&
  Math.abs(a.y - b.y) < 0.5 &&
  Math.abs(a.width - b.width) < 0.5 &&
  Math.abs(a.height - b.height) < 0.5;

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

/** Finds the image that differs between two versions of a page: one that appeared or moved, or failing that one that went. */
function findChangedImage(before: PageSnapshot, after: PageSnapshot): ImageView | undefined {
  return (
    after.images.find((image) => !before.images.some((other) => sameBox(image, other))) ??
    before.images.find((image) => !after.images.some((other) => sameBox(image, other)))
  );
}

/** Scrolls the window so that a line or an image of the page is visible, if it is not already. */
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
  const [selectedImage, setSelectedImage] = useState<number | null>(null);
  const [imageDrag, setImageDrag] = useState<ImageDrag | null>(null);
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const refocus = useRef<MovedLine | null>(null);
  // The image to put the keyboard on once the page shows it, and the last incoming image taken in hand.
  const focusImage = useRef<number | null>(null);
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
        // So does the choice of image: after an undo the same number may be another image.
        setSelectedImage(null);
        if (previous && changedByLatestStep && container.current) {
          const changed = findChangedRun(previous, loaded) ?? findChangedImage(previous, loaded);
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
    const id = focusImage.current;
    if (id === null || !snapshot) return;
    focusImage.current = null;
    container.current?.querySelector<HTMLElement>(`[data-image="${id}"]`)?.focus({ preventScroll: true });
  }, [snapshot]);

  // A press anywhere but on the chosen image, or its handles, lets go of it. So does the keyboard moving on.
  useEffect(() => {
    if (selectedImage === null) return;
    const letGoElsewhere = ({ target }: Event) => {
      const onImage = target instanceof Element && container.current?.contains(target) && target.closest('[data-image-ui]');
      if (!onImage) setSelectedImage(null);
    };
    window.addEventListener('pointerdown', letGoElsewhere, true);
    window.addEventListener('focusin', letGoElsewhere, true);
    return () => {
      window.removeEventListener('pointerdown', letGoElsewhere, true);
      window.removeEventListener('focusin', letGoElsewhere, true);
    };
  }, [selectedImage]);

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

  // A line or an image can be dragged when nothing else is going on, and the page on screen is the one at this zoom.
  const idle =
    !busy &&
    !editing &&
    !draft &&
    pending.length === 0 &&
    !moving &&
    !imageDrag &&
    pendingImages.length === 0 &&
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

  /** Makes an image fill another box of the page, in the PDF. `from` is the page the image was read from. */
  const changeImage = async (from: PageSnapshot, image: ImageView, to: Box, dragged: boolean) => {
    if (sameBox(to, image)) {
      setImageDrag(null);
      return;
    }
    // After a drag the image stays where it was dropped while the PDF catches up.
    if (dragged) setImageDrag({ image, to, dropped: true });
    setBusy(true);
    onNotice(null);
    try {
      const rect = { x: to.x / zoom, y: to.y / zoom, width: to.width / zoom, height: to.height / zoom };
      const result = await client.moveImage(pageIndex, image.id, from.revision, rect, zoom, pixelRatio);
      show(result.snapshot, zoom);
      onEdited(result.history);
    } catch (error) {
      onNotice({ kind: 'error', text: describeImageError(error) });
      onOutOfDate();
    } finally {
      setBusy(false);
      setImageDrag(null);
    }
  };

  const startMovingImage = (image: ImageView, event: ReactPointerEvent) => {
    if (event.button !== 0 || !snapshot) return;
    // A finger on an image scrolls the page, until the image has been chosen with a tap.
    if (event.pointerType === 'touch' && selectedImage !== image.id) return;
    setSelectedImage(image.id);
    if (!idle) return;
    const from = snapshot;
    const box = boxOf(image);
    trackDrag(event, {
      onMove: (dx, dy) => setImageDrag({ image, to: moveWithin(box, dx, dy, pageBox), dropped: false }),
      onDrop: (dx, dy) => void changeImage(from, image, moveWithin(box, dx, dy, pageBox), true),
      onCancel: () => setImageDrag(null),
    });
  };

  const startResizingImage = (image: ImageView, corner: Corner, event: ReactPointerEvent) => {
    if (event.button !== 0 || !snapshot || !idle) return;
    const from = snapshot;
    const box = boxOf(image);
    const resized = (dx: number, dy: number) => resizeFromCorner(box, corner, dx, dy, pageBox, MIN_SIDE);
    trackDrag(event, {
      onMove: (dx, dy) => setImageDrag({ image, to: resized(dx, dy), dropped: false }),
      onDrop: (dx, dy) => void changeImage(from, image, resized(dx, dy), true),
      onCancel: () => setImageDrag(null),
    });
  };

  const removeImage = async (image: ImageView) => {
    if (!snapshot || !idle) return;
    setBusy(true);
    onNotice(null);
    try {
      const result = await client.removeImage(pageIndex, image.id, snapshot.revision, zoom, pixelRatio);
      show(result.snapshot, zoom);
      onEdited(result.history);
      setSelectedImage(null);
    } catch (error) {
      onNotice({ kind: 'error', text: describeImageError(error) });
      onOutOfDate();
    } finally {
      setBusy(false);
    }
  };

  /** The arrow keys move the image in hand a step at a time, Delete removes it, and Esc lets go of it. */
  const handleImageKeyDown = (image: ImageView, event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      setSelectedImage(null);
      event.currentTarget.blur();
      return;
    }
    if (!snapshot || !idle) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      void removeImage(image);
      return;
    }
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const step = (event.shiftKey ? KEY_STEP_LARGE : KEY_STEP) * zoom;
    void changeImage(snapshot, image, moveWithin(boxOf(image), arrow[0] * step, arrow[1] * step, pageBox), false);
  };

  /** Puts a new image on the page: at its own size if there is room, around the spot asked for. */
  const addImage = async ({ id, image, centre }: IncomingImage) => {
    // The images already here are measured as shown, and the new one in PDF points.
    const others = (snapshot?.images ?? []).map((other) => ({
      x: other.x / snapshotZoom,
      y: other.y / snapshotZoom,
      width: other.width / snapshotZoom,
      height: other.height / snapshotZoom,
    }));
    const box = clearOf(placeOnPage(image, size, centre), others, size);
    setPendingImages((current) => [...current, { id, url: image.url, box }]);
    onNotice(null);
    try {
      const result = await client.addImage(pageIndex, image.payload, box, zoom, pixelRatio);
      show(result.snapshot, zoom);
      onEdited(result.history);
      // The newest image is drawn last, and is left chosen, ready to be dragged into place.
      const added = result.snapshot.images.length - 1;
      setSelectedImage(added);
      focusImage.current = added;
    } catch (error) {
      onNotice({ kind: 'error', text: describeAddImageError(error) });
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
   * Which layer a line or an image is on: a line that an image is drawn over
   * lies under that image for the pointer too, and a line written across an
   * image lies over it. A page with no images has only the one layer.
   */
  const layerOf = (order: number): number =>
    (snapshot?.images.filter((image) => image.order < order).length ?? 0) * 2;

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
      className={['page', adding && 'is-adding', (moving || imageDrag) && 'is-moving'].filter(Boolean).join(' ')}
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
          {!snapshot.locked &&
            snapshot.images.map((image) => {
              // While text is being added a click on an image writes over it, so none is shown as chosen.
              const selected = !adding && selectedImage === image.id;
              const dragged = imageDrag?.image.id === image.id;
              const box = boxOf(image);
              return (
                <Fragment key={`image-${image.id}`}>
                  <div
                    className={['image', selected && 'is-selected', dragged && 'is-dragged'].filter(Boolean).join(' ')}
                    style={{ ...toStyle(box), zIndex: layerOf(image.order) + 1 }}
                    role="button"
                    tabIndex={0}
                    data-image={image.id}
                    data-image-ui=""
                    aria-label={`Image ${image.id + 1} on this page. Drag it to move it.`}
                    aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Delete"
                    onPointerDown={(event) => startMovingImage(image, event)}
                    onClick={() => setSelectedImage(image.id)}
                    onFocus={() => setSelectedImage(image.id)}
                    onKeyDown={(event) => handleImageKeyDown(image, event)}
                  />
                  {selected && !imageDrag && (
                    <div className="image-controls" style={toStyle(box)} data-image-ui="">
                      {CORNERS.map((corner) => (
                        <span
                          key={corner}
                          className={`image-handle is-${corner}`}
                          aria-hidden="true"
                          // Keeps the press from taking the keyboard away from the image.
                          onMouseDown={(event) => event.preventDefault()}
                          onPointerDown={(event) => startResizingImage(image, corner, event)}
                        />
                      ))}
                      <button
                        type="button"
                        className={image.y < REMOVE_BUTTON_ROOM ? 'image-remove is-below' : 'image-remove'}
                        aria-label="Remove image"
                        title="Remove image (Delete)"
                        disabled={busy}
                        onClick={() => void removeImage(image)}
                      >
                        <TrashIcon size={16} weight="bold" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </Fragment>
              );
            })}
          {imageDrag && (
            <ImageGhost
              key={`${snapshot.revision}-image-${imageDrag.image.id}`}
              page={canvas}
              from={boxOf(imageDrag.image)}
              to={imageDrag.to}
              dropped={imageDrag.dropped}
            />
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
      {pendingImages.map((added) => (
        <img
          key={added.id}
          className="image-pending"
          src={added.url}
          alt=""
          style={toStyle({
            x: added.box.x * zoom,
            y: added.box.y * zoom,
            width: added.box.width * zoom,
            height: added.box.height * zoom,
          })}
        />
      ))}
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
