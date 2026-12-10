/** How far the pointer must travel before a press counts as a drag, in CSS pixels. */
const DRAG_THRESHOLD = 4;

export interface DragHandlers {
  /** Called as the pointer moves, with how far it is from where it was pressed, in CSS pixels. */
  onMove(dx: number, dy: number): void;
  /** Called when the pointer is let go after a drag. */
  onDrop(dx: number, dy: number): void;
  /** Called when a drag is given up: Esc, or the pointer being taken away. */
  onCancel(): void;
}

/** Gives up the drag in progress, if there is one. Only one thing is ever dragged at a time. */
let giveUpCurrent: (() => void) | null = null;

/** Swallows the click that follows a drag, so letting go does not also press whatever is under the pointer. */
function swallowNextClick(): void {
  const swallow = (event: MouseEvent) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener('click', swallow, true);
  // The click, if there is one, comes straight after the pointer is let go.
  setTimeout(() => window.removeEventListener('click', swallow, true), 0);
}

/**
 * Follows the pointer from a press until it is let go. A press that never
 * travels further than a few pixels is left to be an ordinary click, and
 * calls none of the handlers. Scrolling the window during a drag counts as
 * movement, so what is dragged stays under the pointer.
 */
export function trackDrag(press: { clientX: number; clientY: number; pointerId: number }, handlers: DragHandlers): void {
  // A drag whose end was never seen, as when the pointer is let go outside the window, ends here.
  giveUpCurrent?.();

  const start = { x: press.clientX + window.scrollX, y: press.clientY + window.scrollY };
  let pointer = { x: press.clientX, y: press.clientY };
  let dragging = false;

  const distance = () => ({ dx: pointer.x + window.scrollX - start.x, dy: pointer.y + window.scrollY - start.y });

  const update = () => {
    const { dx, dy } = distance();
    if (!dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    dragging = true;
    handlers.onMove(dx, dy);
  };

  const handleMove = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) return;
    // A mouse moving with no button held was let go where the page could not see it.
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      cancel();
      return;
    }
    pointer = { x: event.clientX, y: event.clientY };
    update();
  };
  const handleUp = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) return;
    stop();
    if (!dragging) return;
    swallowNextClick();
    const { dx, dy } = distance();
    handlers.onDrop(dx, dy);
  };
  const cancel = () => {
    stop();
    if (dragging) handlers.onCancel();
  };
  const handleCancel = (event: PointerEvent) => {
    if (event.pointerId === press.pointerId) cancel();
  };
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !dragging) return;
    // Esc gives up the drag and nothing else.
    event.preventDefault();
    event.stopImmediatePropagation();
    cancel();
  };

  function stop() {
    if (giveUpCurrent === cancel) giveUpCurrent = null;
    window.removeEventListener('pointermove', handleMove);
    window.removeEventListener('pointerup', handleUp);
    window.removeEventListener('pointercancel', handleCancel);
    window.removeEventListener('scroll', update);
    window.removeEventListener('blur', cancel);
    window.removeEventListener('keydown', handleKeyDown, true);
  }

  giveUpCurrent = cancel;
  window.addEventListener('pointermove', handleMove);
  window.addEventListener('pointerup', handleUp);
  window.addEventListener('pointercancel', handleCancel);
  window.addEventListener('scroll', update);
  window.addEventListener('blur', cancel);
  window.addEventListener('keydown', handleKeyDown, true);
}
