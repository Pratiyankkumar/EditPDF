import { MinusIcon, PlusIcon } from '@phosphor-icons/react';
import { zoomIn, zoomOut, zoomPercent } from '../zoom.ts';
import { tip } from './tip.ts';

interface Props {
  /** CSS pixels per PDF point. */
  zoom: number;
  onZoom(zoom: number): void;
  onFit(): void;
}

/** How large the pages are shown: a step smaller, a step larger, or fitted to the window. */
export function ZoomControl({ zoom, onZoom, onFit }: Props) {
  const smaller = zoomOut(zoom);
  const larger = zoomIn(zoom);
  const percent = zoomPercent(zoom);

  return (
    <div className="zoom" role="group" aria-label="Zoom">
      <button
        type="button"
        className="zoom-step"
        onClick={() => onZoom(smaller)}
        disabled={smaller === zoom}
        aria-label="Zoom out"
        {...tip('Zoom out')}
      >
        <MinusIcon size={14} weight="bold" aria-hidden="true" />
      </button>
      <button
        type="button"
        className="zoom-level"
        onClick={onFit}
        aria-label={`Zoom ${percent}%. Fit the page to the window`}
        {...tip('Fit the page to the window')}
      >
        {percent}%
      </button>
      <button
        type="button"
        className="zoom-step"
        onClick={() => onZoom(larger)}
        disabled={larger === zoom}
        aria-label="Zoom in"
        {...tip('Zoom in')}
      >
        <PlusIcon size={14} weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}
