import { useEffect, useRef, type RefObject } from 'react';

/**
 * For a row that scrolls sideways with no scrollbar to show for it. The row
 * is told which of its sides have more beyond them, in `data-more`: `start`,
 * `end` or `both`. `App.css` fades those sides out, so the row is seen to go on.
 */
export function useScrollEdges<T extends HTMLElement>(): RefObject<T | null> {
  const row = useRef<T>(null);
  const update = useRef<() => void>(() => undefined);

  useEffect(() => {
    const element = row.current;
    if (!element) return;
    const look = () => {
      // A pixel of slack: a row scrolled to its end can stop a fraction short of it.
      const start = element.scrollLeft > 1;
      const end = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
      const more = start && end ? 'both' : start ? 'start' : end ? 'end' : null;
      if (more) element.dataset.more = more;
      else delete element.dataset.more;
    };
    update.current = look;
    look();
    element.addEventListener('scroll', look, { passive: true });
    const observer = new ResizeObserver(look);
    observer.observe(element);
    return () => {
      element.removeEventListener('scroll', look);
      observer.disconnect();
    };
  }, []);

  // What the row holds can change with anything that is drawn again, which no observer of its own size sees.
  useEffect(() => update.current());

  return row;
}
