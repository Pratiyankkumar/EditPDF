import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** How long the pointer rests on something before its tip is shown, in milliseconds. */
const SHOW_AFTER = 350;
/** For this long after a tip goes away, the next one is shown at once, so a row of buttons can be read along. */
const STAYS_WARM = 500;
/** The space between a control and its tip, and between a tip and the edge of the window, in CSS pixels. */
const GAP = 6;
const EDGE = 8;

interface Tip {
  /** The control the tip is about. */
  target: Element;
  title: string;
  more: string | null;
}

/** The nearest thing with a tip, from where an event fell. */
function holder(node: EventTarget | null): Element | null {
  return node instanceof Element ? node.closest('[data-tip]') : null;
}

/**
 * Shows the tip of whatever the pointer rests on, or the keyboard has
 * reached, in a small label under it. One of these serves the whole page:
 * a control only has to carry the attributes from `tip` in `tip.ts`.
 *
 * A finger has no way to rest on something without pressing it, so touch
 * shows no tips.
 */
export function Tips() {
  const [shown, setShown] = useState<Tip | null>(null);
  const label = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let waiting: number | undefined;
    /** What the pointer is on, if it has a tip. */
    let over: Element | null = null;
    /** What was last pressed. It has said its piece, and says no more until the pointer has left it. */
    let spent: Element | null = null;
    let showing = false;
    let hiddenAt = -Infinity;

    const show = (target: Element) => {
      const title = target.getAttribute('data-tip');
      if (!title || !target.isConnected) return;
      showing = true;
      setShown({ target, title, more: target.getAttribute('data-tip-more') });
    };
    const hide = () => {
      window.clearTimeout(waiting);
      if (!showing) return;
      showing = false;
      hiddenAt = performance.now();
      setShown(null);
    };

    const handlePointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const target = holder(event.target);
      if (target === over) return;
      over = target;
      if (target !== spent) spent = null;
      const warm = showing || performance.now() - hiddenAt < STAYS_WARM;
      hide();
      if (!target || target === spent) return;
      if (warm) show(target);
      else waiting = window.setTimeout(() => show(target), SHOW_AFTER);
    };
    const handlePointerLeave = () => {
      over = null;
      spent = null;
      hide();
    };
    const handlePointerDown = (event: PointerEvent) => {
      spent = holder(event.target);
      hide();
    };
    const handleFocusIn = (event: FocusEvent) => {
      // Only when the keyboard brought the focus here. A click has the pointer to go by.
      if (!(event.target instanceof Element) || !event.target.matches(':focus-visible')) return;
      const target = holder(event.target);
      if (target && target !== spent) show(target);
    };
    // Any key puts the tip away: Esc, as one would expect, and a key that is about to open a menu where the tip is.
    // When the key moves the focus on, the next control shows its own.
    const handleKeyDown = () => hide();

    const root = document.documentElement;
    document.addEventListener('pointerover', handlePointerOver);
    root.addEventListener('pointerleave', handlePointerLeave);
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      window.clearTimeout(waiting);
      document.removeEventListener('pointerover', handlePointerOver);
      root.removeEventListener('pointerleave', handlePointerLeave);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  // Under the middle of its control, moved in from the edge of the window. It goes above when there is no room
  // below, or when the control asks for that with `data-tip-side="above"` and there is room.
  useLayoutEffect(() => {
    const element = label.current;
    if (!shown || !element) return;
    const box = shown.target.getBoundingClientRect();
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    const left = Math.max(EDGE, Math.min(box.left + box.width / 2 - width / 2, window.innerWidth - width - EDGE));
    const below = box.bottom + GAP;
    const above = box.top - GAP - height;
    const wantsAbove = shown.target.getAttribute('data-tip-side') === 'above';
    const top = (wantsAbove && above >= EDGE) || below + height > window.innerHeight - EDGE ? above : below;
    element.style.left = `${Math.round(left)}px`;
    element.style.top = `${Math.round(top)}px`;
  }, [shown]);

  if (!shown) return null;
  return createPortal(
    // What it says is already on the control for a screen reader, in its name and its description.
    <div ref={label} className="tip" aria-hidden="true">
      <span className="tip-title">{shown.title}</span>
      {shown.more && <span className="tip-more">{shown.more}</span>}
    </div>,
    document.body,
  );
}
