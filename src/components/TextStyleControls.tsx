import { useState } from 'react';
import { TextBIcon, TextItalicIcon } from '@phosphor-icons/react';
import { findFamily } from '../pdf/catalogue.ts';
import type { TextStyle } from '../pdf/protocol.ts';
import { HIGHLIGHT_COLORS } from '../shapeTools.ts';
import { TEXT_COLORS, TEXT_SIZES, type Tool } from '../textTools.ts';
import { FontPicker } from './FontPicker.tsx';

interface Props {
  style: TextStyle;
  /** The tool in hand, which decides which of these have something to act on. The rest stay in view, greyed out. */
  tool: Tool;
  /** The colour of the highlighter, written as #rrggbb. */
  highlightColor: string;
  /** Changes some parts of the style, leaving the rest as they are. */
  onStyle(change: Partial<TextStyle>): void;
  onHighlightColor(color: string): void;
}

const DEFAULT_CUSTOM_COLOR = '#7c3aed';

/** Said by the font, size, bold and italic controls while they are greyed out. */
const NEEDS_ADD_TEXT = 'This sets how new text looks. Choose Add text to use it.';
/** Said by the colours while they are greyed out. */
const NEEDS_COLOR_TOOL = 'This sets the colour of new text, highlights, ticks and crosses. Choose one of those tools to use it.';

/**
 * How what is put on the page will look. The font, size, weight and slant
 * are for new text. The colour is shared: it is the colour of new text, and
 * of ticks and crosses. The highlighter has colours of its own, shown in
 * their place while it is in hand.
 */
export function TextStyleControls({ style, tool, highlightColor, onStyle, onHighlightColor }: Props) {
  // The colour last picked that is not one of the ready-made ones. It stays on offer after another is chosen.
  const [custom, setCustom] = useState(DEFAULT_CUSTOM_COLOR);
  const hasItalic = findFamily(style.fontId)?.hasItalic ?? false;
  const isPreset = TEXT_COLORS.some((color) => color.value === style.color);

  const fontOff = tool !== 'add-text';
  const highlighting = tool === 'highlight';
  const colorOff = !(tool === 'add-text' || tool === 'tick' || tool === 'cross' || highlighting);
  const colors = highlighting ? HIGHLIGHT_COLORS : TEXT_COLORS;
  const color = highlighting ? highlightColor : style.color;
  const setColor = highlighting ? onHighlightColor : (value: string) => onStyle({ color: value });

  return (
    <div className="text-style">
      <div
        className={fontOff ? 'text-style-part is-off' : 'text-style-part'}
        role="group"
        aria-label="How new text looks"
        title={fontOff ? NEEDS_ADD_TEXT : undefined}
      >
        <FontPicker
          value={style.fontId}
          disabled={fontOff}
          title={fontOff ? NEEDS_ADD_TEXT : 'Font'}
          onChange={(fontId) => onStyle({ fontId })}
        />

        <select
          className="field text-style-size"
          aria-label="Size in points"
          title={fontOff ? NEEDS_ADD_TEXT : 'Size in points'}
          disabled={fontOff}
          value={style.size}
          onChange={(event) => onStyle({ size: Number(event.target.value) })}
        >
          {TEXT_SIZES.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
        <span className="toolbar-divider" aria-hidden="true" />

        <div className="text-style-group">
          <button
            type="button"
            className={style.bold ? 'button is-icon is-on' : 'button is-icon'}
            aria-pressed={style.bold}
            aria-label="Bold"
            title={fontOff ? NEEDS_ADD_TEXT : 'Bold'}
            disabled={fontOff}
            onClick={() => onStyle({ bold: !style.bold })}
          >
            <TextBIcon size={16} weight="bold" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={style.italic && hasItalic ? 'button is-icon is-on' : 'button is-icon'}
            aria-pressed={style.italic && hasItalic}
            aria-label="Italic"
            title={fontOff ? NEEDS_ADD_TEXT : hasItalic ? 'Italic' : 'This font has no italic'}
            disabled={fontOff || !hasItalic}
            onClick={() => onStyle({ italic: !style.italic })}
          >
            <TextItalicIcon size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>
      </div>
      <span className="toolbar-divider" aria-hidden="true" />

      <div
        className={colorOff ? 'text-style-part is-off' : 'text-style-part'}
        role="group"
        aria-label={highlighting ? 'Highlighter colour' : 'Colour'}
        title={colorOff ? NEEDS_COLOR_TOOL : undefined}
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
              title={colorOff ? NEEDS_COLOR_TOOL : choice.name}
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
              title={colorOff ? NEEDS_COLOR_TOOL : 'Another colour'}
              disabled={colorOff}
              value={isPreset ? custom : style.color}
              // A click alone chooses the colour it shows; picking in the window that opens changes it.
              onClick={() => onStyle({ color: isPreset ? custom : style.color })}
              onChange={(event) => {
                setCustom(event.target.value);
                onStyle({ color: event.target.value });
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
