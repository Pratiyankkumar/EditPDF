import { useEffect, useRef, type RefObject } from 'react';
import { giveUpDrag } from './components/drag.ts';

/** A point of the window, in CSS pixels from its top-left corner. */
export interface ScreenPoint {
  x: number;
  y: number;
}

interface Handlers {
  /** How many times smaller and larger the fingers may make what they are on. */
  limits(): { least: number; most: number };
  /**
   * Called when the fingers are lifted, with how many times larger they made
   * it and where the middle of them ended. The element is still shown as the
   * fingers left it: whoever is told lays it out again, then calls `endPinch`.
   */
  onPinch(scale: number, at: ScreenPoint): void;
}

/** Shows the element as it is laid out again, once what two fingers did to it has been taken up. */
export function endPinch(element: HTMLElement | null): void {
  if (!element) return;
  element.style.transform = '';
  element.style.transformOrigin = '';
}

/**
 * Lets two fingers on an element make it larger or smaller, and carry it
 * about. While they are down the element is only stretched, which costs
 * nothing, and it follows the fingers: what was between them stays between
 * them. The browser's own pinch is switched off for the editor, in `index.css`.
 *
 * `active` says whether the element is there to be pinched.
 */
export function usePinch(target: RefObject<HTMLElement | null>, active: boolean, handlers: Handlers): void {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });

  useEffect(() => {
    const element = target.current;
    if (!active || !element) return;
    // The fingers as they came down, and what they have done since.
    let pinch: { distance: number; centre: ScreenPoint; scale: number; at: ScreenPoint } | null = null;

    const read = (touches: TouchList) => {
      const [first, second] = [touches[0], touches[1]];
      return {
        distance: Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY),
        centre: { x: (first.clientX + second.clientX) / 2, y: (first.clientY + second.clientY) / 2 },
      };
    };

    const finish = (event: TouchEvent) => {
      if (!pinch) return;
      // Lifting the fingers is not a tap on whatever is under them.
      if (event.cancelable) event.preventDefault();
      const { scale, at } = pinch;
      pinch = null;
      latest.current.onPinch(scale, at);
    };

    const handleStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) {
        // A third finger ends it where it is.
        finish(event);
        return;
      }
      const onElement = Array.from(event.touches).every(
        (touch) => touch.target instanceof Node && element.contains(touch.target),
      );
      const { distance, centre } = read(event.touches);
      if (!onElement || distance < 1) return;
      // The first finger may have begun to draw, or to drag something.
      giveUpDrag();
      if (event.cancelable) event.preventDefault();
      const box = element.getBoundingClientRect();
      element.style.transformOrigin = `${centre.x - box.left}px ${centre.y - box.top}px`;
      pinch = { distance, centre, scale: 1, at: centre };
    };

    const handleMove = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return;
      // Kept from the browser, which would scroll the page with the fingers.
      if (event.cancelable) event.preventDefault();
      const { distance, centre } = read(event.touches);
      const { least, most } = latest.current.limits();
      pinch.scale = Math.min(most, Math.max(least, distance / pinch.distance));
      pinch.at = centre;
      const dx = centre.x - pinch.centre.x;
      const dy = centre.y - pinch.centre.y;
      element.style.transform = `translate(${dx}px, ${dy}px) scale(${pinch.scale})`;
    };

    // The moves must be free to be kept from the browser, which listeners are not unless they say so.
    element.addEventListener('touchstart', handleStart, { passive: false });
    element.addEventListener('touchmove', handleMove, { passive: false });
    element.addEventListener('touchend', finish, { passive: false });
    element.addEventListener('touchcancel', finish);
    return () => {
      element.removeEventListener('touchstart', handleStart);
      element.removeEventListener('touchmove', handleMove);
      element.removeEventListener('touchend', finish);
      element.removeEventListener('touchcancel', finish);
      endPinch(element);
    };
  }, [target, active]);
}
