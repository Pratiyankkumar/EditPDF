import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { RunView } from '../pdf/protocol.ts';

/** Room kept around the line, in CSS pixels, so that tails and accents reaching past its box come along. */
const MARGIN = 3;

interface Props {
  /** The page's image, which the line is copied from. */
  page: RefObject<HTMLCanvasElement | null>;
  run: RunView;
  /** How far the line has been dragged from its place, in CSS pixels. */
  dx: number;
  dy: number;
  /** The page colour beside the line, used to dim the place it is leaving. */
  background: string;
  /** True once the line has been let go and is being moved in the PDF. */
  dropped: boolean;
}

/** A line of the page while it is being dragged: a picture of it that follows the pointer. */
export function RunGhost({ page, run, dx, dy, background, dropped }: Props) {
  const picture = useRef<HTMLCanvasElement>(null);
  const left = run.x - MARGIN;
  const top = run.y - MARGIN;
  const width = run.width + MARGIN * 2;
  const height = run.height + MARGIN * 2;

  // The picture is of the line as it was when the drag began, which is all a drag ever shows.
  useLayoutEffect(() => {
    const source = page.current;
    const target = picture.current;
    if (!source || !target) return;
    // The page's image has more pixels than the page has CSS pixels on a sharp screen.
    const scale = source.width / source.getBoundingClientRect().width;
    target.width = Math.round(width * scale);
    target.height = Math.round(height * scale);
    target
      .getContext('2d')
      ?.drawImage(
        source,
        Math.round(left * scale),
        Math.round(top * scale),
        target.width,
        target.height,
        0,
        0,
        target.width,
        target.height,
      );
  }, [page, left, top, width, height]);

  const box = { left, top, width, height };
  return (
    <>
      <div className="run-leaving" style={{ ...box, background }} />
      <canvas
        ref={picture}
        className={dropped ? 'run-ghost is-dropped' : 'run-ghost'}
        style={{ ...box, transform: `translate(${dx}px, ${dy}px)` }}
      />
    </>
  );
}
