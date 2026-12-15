import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { DotsSixVerticalIcon } from '@phosphor-icons/react';
import type { TextStyle } from '../pdf/protocol.ts';
import { useWebFont } from '../webFonts.ts';
import { fontCss, measure } from './newTextStyle.ts';
import { tip } from './tip.ts';

/** Room between the text and the edge of its field, in CSS pixels. */
const PADDING_X = 4;
const PLACEHOLDER = 'Type here';

interface Props {
  /** Where the text's baseline starts, in CSS pixels from the page's top-left corner. */
  x: number;
  baseline: number;
  text: string;
  style: TextStyle;
  /** CSS pixels per PDF point. */
  zoom: number;
  /** True once the text has been handed over and is being added to the PDF. */
  pending: boolean;
  onChange?(text: string): void;
  /** Called when the user is done: Enter, or a click anywhere else on the page. */
  onFinish?(): void;
  onCancel?(): void;
  /** Called when the handle beside the field is pressed, to drag the text somewhere else. */
  onGrip?(event: ReactPointerEvent): void;
}

/** A field for typing new text straight onto a page, shown as the text will look once added. */
export function NewTextEditor({
  x,
  baseline,
  text,
  style,
  zoom,
  pending,
  onChange,
  onFinish,
  onCancel,
  onGrip,
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const css = fontCss(style, zoom);
  // Draws the field again once the real font has arrived, so its width is measured in that font.
  useWebFont(style.fontId, style.bold, style.italic);

  // Typing carries on after a font, size, colour or zoom is chosen in the toolbar.
  useEffect(() => {
    if (!pending) input.current?.focus({ preventScroll: true });
  }, [pending, style, zoom]);

  // A press anywhere else finishes the text. The toolbar is left out, so the
  // look of the text can be changed while it is being typed.
  const finish = useRef(onFinish);
  useEffect(() => {
    finish.current = onFinish;
  });
  useEffect(() => {
    if (pending) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      // A press outside the app is on the window's own parts, such as a scrollbar.
      if (!(target instanceof Element) || !target.closest('.app')) return;
      if (root.current?.contains(target) || target.closest('.toolbar, .notice')) return;
      finish.current?.();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [pending]);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      onFinish?.();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      // Kept from the window, where Esc would also put the tool away.
      event.stopPropagation();
      onCancel?.();
    }
  };

  const font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize}px ${css.fontFamily}`;
  const shown = text === '' ? PLACEHOLDER : text;
  const textWidth = measure(shown, font)?.width ?? shown.length * css.fontSize * 0.6;
  // Room for a few more letters, so the field never clips what is being typed.
  const width = Math.ceil(textWidth + PADDING_X * 2 + (pending ? 0 : css.fontSize * 1.5));

  // The strut is a box whose bottom edge is its baseline. The row lines the
  // text's baseline up with it, so the text sits exactly `strut` below the
  // top of the row whatever the font's own measurements are.
  const strut = Math.ceil(css.fontSize * 2);
  const rowStyle: CSSProperties = {
    left: x - PADDING_X,
    top: baseline - strut,
  };
  const inputStyle: CSSProperties = {
    ...css,
    width,
    padding: `0 ${PADDING_X}px`,
    color: style.color,
  };

  return (
    <div ref={root} className={pending ? 'new-text is-pending' : 'new-text'} style={rowStyle}>
      {onGrip && (
        <span
          className="grip new-text-grip"
          // Level with the middle of the letters, which sit on a line `strut` below the top.
          style={{ top: strut - css.fontSize * 0.35 }}
          {...tip('Drag to move')}
          aria-hidden="true"
          // Typing carries on in the field while it is dragged.
          onMouseDown={(event) => event.preventDefault()}
          onPointerDown={onGrip}
        >
          <DotsSixVerticalIcon size={14} weight="bold" />
        </span>
      )}
      <span className="new-text-strut" style={{ height: strut }} />
      <input
        ref={input}
        className="new-text-input"
        style={inputStyle}
        value={text}
        readOnly={pending}
        aria-busy={pending}
        aria-label="New text"
        placeholder={pending ? undefined : PLACEHOLDER}
        spellCheck={false}
        autoComplete="off"
        // What the key that adds the text says on a phone's keyboard.
        enterKeyHint="done"
        onChange={(event) => onChange?.(event.target.value)}
        onKeyDown={handleKeyDown}
      />
    </div>
  );
}
