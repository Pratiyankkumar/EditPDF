import { useState } from 'react';
import { TextBIcon, TextItalicIcon } from '@phosphor-icons/react';
import type { LineEdit, LineStyle } from '../lineStyle.ts';
import { findFamily } from '../pdf/catalogue.ts';
import type { TextStyle } from '../pdf/protocol.ts';
import { STROKE_WIDTHS } from '../pdf/drawing.ts';
import { HIGHLIGHT_COLORS, isDrawTool } from '../shapeTools.ts';
import { TEXT_COLORS, TEXT_SIZES, type Tool } from '../textTools.ts';
import { FontPicker } from './FontPicker.tsx';
import { tip } from './tip.ts';

interface Props {
  /** How new text will look. */
  style: TextStyle;
  /** The tool in hand, which decides which of these have something to act on. The rest stay in view, greyed out. */
  tool: Tool;
  /** The colour of the highlighter, written as #rrggbb. */
  highlightColor: string;
  /** How thick the pen that draws is, in PDF points. */
  strokeWidth: number;
  /** The line being edited, if one is. While it is, these show how it looks, and change it. */
  line: LineEdit | null;
  /** Changes some parts of the style, leaving the rest as they are. */
  onStyle(change: Partial<TextStyle>): void;
  onHighlightColor(color: string): void;
  onStrokeWidth(width: number): void;
  /** Changes some parts of how the line being edited is to look. */
  onLineStyle(change: Partial<LineStyle>): void;
}

const DEFAULT_CUSTOM_COLOR = '#7c3aed';

/** Said by the font, size, bold and italic controls while they are greyed out. */
const NEEDS_TEXT = tip('How text looks', 'Click a line to change its look, or choose Add text for new text.');
/** Said by the colours while they are greyed out. */
const NEEDS_COLOR_TOOL = tip(
  'Colour',
  'Click a line of text to change its colour, or choose a tool that adds something in colour.',
);
/** Said by bold and italic for a line still in a font the PDF brought with it, which has no other weight or slant to switch to. */
const MOVES_TO_CLOSEST = 'The line changes to the closest font the editor has';

/**
 * How text looks: the line being edited, when there is one, and otherwise
 * what is put on the page next. The font, size, weight and slant are for
 * text. The colour is shared with ticks, crosses and whatever is drawn. The
 * highlighter has colours of its own, shown in their place while it is in
 * hand. While a pen or a shape is in hand, the size of text gives up its
 * place to the thickness of the pen.
 */
export function TextStyleControls({
  style,
  tool,
  highlightColor,
  strokeWidth,
  line,
  onStyle,
  onHighlightColor,
  onStrokeWidth,
  onLineStyle,
}: Props) {
  // The colour last picked that is not one of the ready-made ones. It stays on offer after another is chosen.
  const [custom, setCustom] = useState(DEFAULT_CUSTOM_COLOR);
  // The line that colour was picked for, if it was picked for one.
  const [customFor, setCustomFor] = useState<number | null>(null);

  // What the controls show: the line's look while one is being edited, or the look of new text.
  const look: LineStyle = line ? line.style : style;
  const fontOff = !line && tool !== 'add-text';
  const highlighting = !line && tool === 'highlight';
  const drawing = !line && isDrawTool(tool);
  const colorOff = !line && !(tool === 'add-text' || tool === 'tick' || tool === 'cross' || highlighting || drawing);
  const colors = highlighting ? HIGHLIGHT_COLORS : TEXT_COLORS;
  const color = highlighting ? highlightColor : look.color;
  const isPreset = TEXT_COLORS.some((choice) => choice.value === look.color);
  // A line in a colour of its own has that colour kept beside the ready-made ones, so it can be gone back to.
  const ownColor = line && !TEXT_COLORS.some((choice) => choice.value === line.original.color) ? line.original.color : null;
  const spare = line && ownColor !== null && customFor !== line.id ? ownColor : custom;
  // A font the PDF brought with it comes in one weight and slant. Asking for another moves the line to the editor's closest font.
  const keepsOwnFont = look.fontId === null;
  const hasItalic = look.fontId === null || (findFamily(look.fontId)?.hasItalic ?? false);
  // A line can be any size, so its own is offered among the usual ones, as is the size it had.
  const sizes = [...new Set([...TEXT_SIZES, look.size, ...(line ? [line.original.size] : [])])].sort((a, b) => a - b);

  const setFont = (fontId: string | null) => {
    if (!line) {
      if (fontId !== null) onStyle({ fontId });
      return;
    }
    // Back in its own font, the line has the weight and slant that font has.
    if (fontId === null) onLineStyle({ fontId, bold: line.original.bold, italic: line.original.italic });
    else onLineStyle({ fontId });
  };
  const setSize = (size: number) => (line ? onLineStyle({ size }) : onStyle({ size }));
  const setWeight = (change: { bold?: boolean; italic?: boolean }) => {
    if (!line) onStyle(change);
    else onLineStyle(line.style.fontId === null ? { fontId: line.closestFontId, ...change } : change);
  };
  const setColor = (value: string) => {
    if (line) onLineStyle({ color: value });
    else if (highlighting) onHighlightColor(value);
    else onStyle({ color: value });
  };

  return (
    <div className="text-style">
      <div
        className={fontOff ? 'text-style-part is-off' : 'text-style-part'}
        role="group"
        aria-label={line ? 'How this line looks' : 'How new text looks'}
        // While it is greyed out, the pointer is on the part as a whole, and it says why.
        {...(fontOff ? NEEDS_TEXT : null)}
      >
        <FontPicker
          value={look.fontId}
          offerOriginal={line?.original.fontId === null}
          disabled={fontOff}
          tip={fontOff ? null : 'Font'}
          onChange={setFont}
        />
      </div>

      {drawing ? (
        <div className="text-style-part" role="group" aria-label="How the pen draws">
          <select
            className="field text-style-size"
            aria-label="Thickness of the pen in points"
            {...tip('Thickness of the pen')}
            value={strokeWidth}
            onChange={(event) => onStrokeWidth(Number(event.target.value))}
          >
            {STROKE_WIDTHS.map((width) => (
              <option key={width} value={width}>
                {width} pt
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className={fontOff ? 'text-style-part is-off' : 'text-style-part'} {...(fontOff ? NEEDS_TEXT : null)}>
          <select
            className="field text-style-size"
            aria-label="Size in points"
            {...(fontOff ? null : tip('Size in points'))}
            disabled={fontOff}
            value={look.size}
            onChange={(event) => setSize(Number(event.target.value))}
          >
            {sizes.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>
      )}
      <span className="toolbar-divider" aria-hidden="true" />

      <div
        className={fontOff ? 'text-style-part is-off' : 'text-style-part'}
        role="group"
        aria-label={line ? 'Weight and slant of this line' : 'Weight and slant of new text'}
        {...(fontOff ? NEEDS_TEXT : null)}
      >
        <div className="text-style-group">
          <button
            type="button"
            className={look.bold ? 'button is-icon is-on' : 'button is-icon'}
            aria-pressed={look.bold}
            aria-label="Bold"
            {...(fontOff ? null : keepsOwnFont ? tip('Bold', MOVES_TO_CLOSEST) : tip('Bold'))}
            disabled={fontOff}
            onClick={() => setWeight({ bold: !look.bold })}
          >
            <TextBIcon size={16} weight="bold" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={look.italic && hasItalic ? 'button is-icon is-on' : 'button is-icon'}
            aria-pressed={look.italic && hasItalic}
            aria-label="Italic"
            {...(fontOff
              ? null
              : !hasItalic
                ? tip('Italic', 'This font has no italic')
                : keepsOwnFont
                  ? tip('Italic', MOVES_TO_CLOSEST)
                  : tip('Italic'))}
            disabled={fontOff || !hasItalic}
            onClick={() => setWeight({ italic: !look.italic })}
          >
            <TextItalicIcon size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>
      </div>
      <span className="toolbar-divider" aria-hidden="true" />

      <div
        className={colorOff ? 'text-style-part is-off' : 'text-style-part'}
        role="group"
        aria-label={highlighting ? 'Highlighter colour' : line ? 'Colour of this line' : 'Colour'}
        {...(colorOff ? NEEDS_COLOR_TOOL : null)}
      >
        <div className="text-style-group">
          {colors.map((choice) => (
            <button
              key={choice.value}
              type="button"
              className={color === choice.value ? 'swatch is-on' : 'swatch'}
              style={{ color: choice.value }}
              aria-pressed={color === choice.value}
              aria-label={choice.name}
              {...(colorOff ? null : tip(choice.name))}
              disabled={colorOff}
              onClick={() => setColor(choice.value)}
            />
          ))}
          {/* A highlighter has to be pale for the text under it to read, so it is not given any colour at all. */}
          {!highlighting && (
            <input
              type="color"
              className={isPreset ? 'swatch-custom' : 'swatch-custom is-on'}
              aria-label="Another colour"
              {...(colorOff ? null : tip('Another colour'))}
              disabled={colorOff}
              value={isPreset ? spare : look.color}
              // A click alone chooses the colour it shows; picking in the window that opens changes it.
              onClick={() => setColor(isPreset ? spare : look.color)}
              onChange={(event) => {
                setCustom(event.target.value);
                setCustomFor(line?.id ?? null);
                setColor(event.target.value);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
