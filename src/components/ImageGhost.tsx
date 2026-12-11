import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { Box } from './imageGeometry.ts';

interface Props {
  /** The page's image, which the picture is copied from. */
  page: RefObject<HTMLCanvasElement | null>;
  /** Where the picture is on the page, in CSS pixels. */
  from: Box;
  /** Where it has been dragged to, and how large, in CSS pixels. */
  to: Box;
  /** True once the picture has been let go and is being changed in the PDF. */
  dropped: boolean;
}

/** A picture on the page while it is being moved or resized: a copy of it that follows the pointer. */
export function ImageGhost({ page, from, to, dropped }: Props) {
  const picture = useRef<HTMLCanvasElement>(null);
  const { x, y, width, height } = from;

  // The copy is of the picture as it was when the drag began. Stretching it to the new size is left to the browser.
  useLayoutEffect(() => {
    const source = page.current;
    const target = picture.current;
    if (!source || !target) return;
    // The page's image has more pixels than the page has CSS pixels on a sharp screen.
    const scale = source.width / source.getBoundingClientRect().width;
    target.width = Math.max(1, Math.round(width * scale));
    target.height = Math.max(1, Math.round(height * scale));
    target
      .getContext('2d')
      ?.drawImage(
        source,
        Math.round(x * scale),
        Math.round(y * scale),
        target.width,
        target.height,
        0,
        0,
        target.width,
        target.height,
      );
  }, [page, x, y, width, height]);

  return (
    <>
      <div className="image-leaving" style={{ left: x, top: y, width, height }} />
      <canvas
        ref={picture}
        className={dropped ? 'image-ghost is-dropped' : 'image-ghost'}
        style={{ left: to.x, top: to.y, width: to.width, height: to.height }}
      />
    </>
  );
}
