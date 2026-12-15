import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { restyleBetween, type LineStyle } from '../lineStyle.ts';
import { resolveFace } from '../pdf/catalogue.ts';
import type { RunView } from '../pdf/protocol.ts';
import { useWebFont, webFontFamily } from '../webFonts.ts';
import { cssFontFamily } from './fontStyle.ts';

interface Props {
  run: RunView;
  /** Colour of the page behind the text, so the field hides the original line. */
  background: string;
  /** How the line looked when the edit began. */
  original: LineStyle;
  /** How it is to look, as chosen in the toolbar while it is edited. */
  style: LineStyle;
  /** True while the edit is being applied; the field is locked meanwhile. */
  busy: boolean;
  onCommit(text: string): void;
  onCancel(): void;
}

const PADDING_X = 4;
const PADDING_Y = 2;

/** Where a press does not end the edit: the controls that change the line's look, and a message about it. */
const KEEPS_EDITING = '.text-style, .font-menu, .notice';

/** The control that opens the browser's window for picking any colour. */
const COLOR_WINDOW = '.text-style input[type="color"]';

let measuringContext: CanvasRenderingContext2D | null | undefined;

function measureText(text: string, font: string): number {
  if (measuringContext === undefined) {
    measuringContext = document.createElement('canvas').getContext('2d');
  }
  if (!measuringContext) return text.length * 8;
  measuringContext.font = font;
  return measuringContext.measureText(text).width;
}

/**
 * A text field laid over one line of the page, styled to resemble that line,
 * and to follow the font, size and colour picked for it in the toolbar.
 */
export function RunEditor({ run, background, original, style, busy, onCommit, onCancel }: Props) {
  const [value, setValue] = useState(run.text);
  const input = useRef<HTMLInputElement>(null);
  // Set once the edit has been handed over, so that a press and the loss of focus it causes do not hand it over twice.
  const handedOver = useRef(false);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  // Typing carries on after a font, size or colour is chosen in the toolbar. The window
  // for picking any colour is left alone while it is open: taking the keyboard from it would close it.
  useEffect(() => {
    if (!document.activeElement?.matches(COLOR_WINDOW)) input.current?.focus({ preventScroll: true });
  }, [style]);
  useEffect(() => {
    // The browser says so when that window is closed with a colour chosen.
    const handleChange = (event: Event) => {
      if (event.target instanceof Element && event.target.matches(COLOR_WINDOW)) {
        input.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('change', handleChange);
    return () => document.removeEventListener('change', handleChange);
  }, []);

  // An edit that was turned away, as for a letter no font can draw, leaves the field open to be tried again.
  useEffect(() => {
    if (!busy) handedOver.current = false;
  }, [busy]);

  const finish = () => {
    if (busy || handedOver.current) return;
    handedOver.current = true;
    if (value.trim() === run.text && !restyleBetween(original, style)) onCancel();
    else onCommit(value);
  };

  // A press anywhere else finishes the line. The controls for its look are left
  // out, so that they can be used while it is being edited.
  const finishOnPress = useRef(finish);
  const cancelOnEsc = useRef(onCancel);
  useEffect(() => {
    finishOnPress.current = finish;
    cancelOnEsc.current = () => {
      if (!busy) onCancel();
    };
  });
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      // A press outside the app is on the window's own parts, such as a scrollbar.
      if (!(target instanceof Element) || !target.closest('.app')) return;
      if (target === input.current || target.closest(KEEPS_EDITING)) return;
      finishOnPress.current();
    };
    // Esc gives the edit up from those controls too, where the keyboard is left after a menu is closed.
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest(KEEPS_EDITING)) cancelOnEsc.current();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // The line is shown in the font chosen for it. One the PDF brought with it is stood in for by a system font of its kind.
  const face = style.fontId === null ? null : resolveFace(style.fontId, style.bold, style.italic);
  useWebFont(style.fontId ?? undefined, style.bold, style.italic);
  const fontFamily = style.fontId === null ? cssFontFamily(run.family) : webFontFamily(style.fontId);
  const fontWeight = (face?.bold ?? style.bold) ? 700 : 400;
  const fontStyle = (face?.italic ?? style.italic) ? 'italic' : 'normal';
  // How many times its own size the line is to be. The field grows and shrinks about the line's baseline, as the saved text will.
  const scale = style.size / original.size;
  const fontSize = run.fontSize * scale;
  const font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
  const textWidth = Math.max(run.width, measureText(value, font));
  const width = textWidth + PADDING_X * 2 + fontSize;

  // The field grows the same way the saved text will: away from the edge it is aligned on.
  let left = run.x - PADDING_X;
  if (run.anchor === 'right') left = run.x + run.width + PADDING_X - width;
  else if (run.anchor === 'center') left = run.x + run.width / 2 - width / 2;

  // The field always covers the line as it is on the page, however small the text in it is made.
  // Made smaller, the text keeps to the part of the field that reaches as far from the baseline as it does.
  const above = run.baseline - run.y;
  const below = run.height - above;
  const spare = Math.max(1, scale) - scale;
  const height = run.height * Math.max(1, scale) + PADDING_Y * 2;
  const css: CSSProperties = {
    left,
    top: run.baseline - above * Math.max(1, scale) - PADDING_Y,
    width,
    height,
    padding: `${above * spare}px ${PADDING_X}px ${below * spare}px`,
    textAlign: run.anchor,
    fontFamily,
    fontWeight,
    fontStyle,
    fontSize,
    lineHeight: `${run.height * scale + PADDING_Y * 2}px`,
    // The line's own colour may be partly see-through, which the colours on offer never are.
    color: style.color === original.color ? run.color : style.color,
    background,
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
      style={css}
      value={value}
      readOnly={busy}
      aria-busy={busy}
      aria-label="Edit text"
      spellCheck={false}
      autoComplete="off"
      // What the key that keeps the line says on a phone's keyboard.
      enterKeyHint="done"
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={handleKeyDown}
      // The keyboard moving on to something else finishes the line too, unless it is to one of the controls for its look.
      onBlur={(event) => {
        if (event.relatedTarget instanceof Element && !event.relatedTarget.closest(KEEPS_EDITING)) finish();
      }}
    />
  );
}
