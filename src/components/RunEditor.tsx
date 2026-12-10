import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { RunView } from '../pdf/protocol.ts';
import { useWebFont, webFontFamily } from '../webFonts.ts';
import { cssFontFamily } from './fontStyle.ts';

interface Props {
  run: RunView;
  /** Colour of the page behind the text, so the field hides the original line. */
  background: string;
  /** True while the edit is being applied; the field is locked meanwhile. */
  busy: boolean;
  onCommit(text: string): void;
  onCancel(): void;
}

const PADDING_X = 4;
const PADDING_Y = 2;

let measuringContext: CanvasRenderingContext2D | null | undefined;

function measureText(text: string, font: string): number {
  if (measuringContext === undefined) {
    measuringContext = document.createElement('canvas').getContext('2d');
  }
  if (!measuringContext) return text.length * 8;
  measuringContext.font = font;
  return measuringContext.measureText(text).width;
}

/** A text field laid over one line of the page, styled to resemble that line. */
export function RunEditor({ run, background, busy, onCommit, onCancel }: Props) {
  const [value, setValue] = useState(run.text);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  // Text in one of the editor's own fonts is shown in that font; the field is drawn again once it has loaded.
  useWebFont(run.fontId, run.bold, run.italic);
  const fontFamily = run.fontId ? webFontFamily(run.fontId) : cssFontFamily(run.family);
  const fontWeight = run.bold ? 700 : 400;
  const fontStyle = run.italic ? 'italic' : 'normal';
  const font = `${fontStyle} ${fontWeight} ${run.fontSize}px ${fontFamily}`;
  const textWidth = Math.max(run.width, measureText(value, font));
  const width = textWidth + PADDING_X * 2 + run.fontSize;

  // The field grows the same way the saved text will: away from the edge it is aligned on.
  let left = run.x - PADDING_X;
  if (run.anchor === 'right') left = run.x + run.width + PADDING_X - width;
  else if (run.anchor === 'center') left = run.x + run.width / 2 - width / 2;

  const style: CSSProperties = {
    left,
    top: run.y - PADDING_Y,
    width,
    height: run.height + PADDING_Y * 2,
    padding: `0 ${PADDING_X}px`,
    textAlign: run.anchor,
    fontFamily,
    fontWeight,
    fontStyle,
    fontSize: run.fontSize,
    lineHeight: `${run.height + PADDING_Y * 2}px`,
    color: run.color,
    background,
  };

  const finish = () => {
    if (busy) return;
    if (value.trim() === run.text) onCancel();
    else onCommit(value);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      finish();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (!busy) onCancel();
    }
  };

  return (
    <input
      ref={input}
      className="run-editor"
      style={style}
      value={value}
      readOnly={busy}
      aria-busy={busy}
      aria-label="Edit text"
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={finish}
    />
  );
}
