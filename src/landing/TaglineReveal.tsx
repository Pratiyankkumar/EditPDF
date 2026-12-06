import { useEffect, useRef, useState } from 'react';
import { litWordCount } from './tagline.ts';

interface Props {
  /** The tagline, one sentence per entry. Each starts on its own line. */
  lines: string[];
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The page's core promise in large type. Each word starts muted and takes its
 * full colour as the reader scrolls it past a line on the screen.
 */
export function TaglineReveal({ lines }: Props) {
  const wordsByLine = lines.map((line) => line.split(' '));
  const wordCount = wordsByLine.reduce((total, words) => total + words.length, 0);
  const block = useRef<HTMLHeadingElement>(null);
  // People who ask for less motion see the whole tagline at full colour from the start.
  const [lit, setLit] = useState(() => (prefersReducedMotion() ? wordCount : 0));

  useEffect(() => {
    const element = block.current;
    if (!element || prefersReducedMotion()) return;

    let frame = 0;
    const update = () => {
      frame = 0;
      const box = element.getBoundingClientRect();
      const count = litWordCount(box.top, box.height, window.innerHeight, wordCount);
      // Words stay lit once reached, so scrolling back up does not replay the effect.
      setLit((current) => Math.max(current, count));
    };
    // Scrolling fires many times a frame; the work is done at most once per frame.
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [wordCount]);

  return (
    <section className="lp-tagline" aria-label="What EditPDF is for">
      <h2 ref={block} className="lp-tagline-text">
        {wordsByLine.map((words, lineIndex) => {
          // Words are numbered across the whole tagline, so they light up in reading order.
          const firstIndex = wordsByLine.slice(0, lineIndex).reduce((total, line) => total + line.length, 0);
          return (
            <span key={lineIndex} className="lp-tagline-line">
              {words.map((word, index) => (
                <span
                  key={index}
                  className={firstIndex + index < lit ? 'lp-tagline-word is-lit' : 'lp-tagline-word'}
                >
                  {word}{' '}
                </span>
              ))}
            </span>
          );
        })}
      </h2>
    </section>
  );
}
