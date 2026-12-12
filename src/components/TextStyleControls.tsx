import { useState } from 'react';
import { TextBIcon, TextItalicIcon } from '@phosphor-icons/react';
import { findFamily } from '../pdf/catalogue.ts';
import type { TextStyle } from '../pdf/protocol.ts';
import { TEXT_COLORS, TEXT_SIZES } from '../textTools.ts';
import { FontPicker } from './FontPicker.tsx';

interface Props {
  style: TextStyle;
  /** True when no text is being added, so there is nothing for these to act on. They stay in view, greyed out. */
  disabled: boolean;
  /** Changes some parts of the style, leaving the rest as they are. */
  onStyle(change: Partial<TextStyle>): void;
}

const DEFAULT_CUSTOM_COLOR = '#7c3aed';

/** Said by every control while they are greyed out. */
const NEEDS_ADD_TEXT = 'This sets how new text looks. Choose Add text to use it.';

/** How new text will look: its font, size, weight, slant and colour. */
export function TextStyleControls({ style, disabled, onStyle }: Props) {
  // The colour last picked that is not one of the ready-made ones. It stays on offer after another is chosen.
  const [custom, setCustom] = useState(DEFAULT_CUSTOM_COLOR);
  const hasItalic = findFamily(style.fontId)?.hasItalic ?? false;
  const isPreset = TEXT_COLORS.some((color) => color.value === style.color);

  return (
    <div
      className={disabled ? 'text-style is-off' : 'text-style'}
      role="group"
      aria-label="How new text looks"
      title={disabled ? NEEDS_ADD_TEXT : undefined}
    >
      <FontPicker
        value={style.fontId}
        disabled={disabled}
        title={disabled ? NEEDS_ADD_TEXT : 'Font'}
        onChange={(fontId) => onStyle({ fontId })}
      />

      <select
        className="field text-style-size"
        aria-label="Size in points"
        title={disabled ? NEEDS_ADD_TEXT : 'Size in points'}
        disabled={disabled}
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
          title={disabled ? NEEDS_ADD_TEXT : 'Bold'}
          disabled={disabled}
          onClick={() => onStyle({ bold: !style.bold })}
        >
          <TextBIcon size={16} weight="bold" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={style.italic && hasItalic ? 'button is-icon is-on' : 'button is-icon'}
          aria-pressed={style.italic && hasItalic}
          aria-label="Italic"
          title={disabled ? NEEDS_ADD_TEXT : hasItalic ? 'Italic' : 'This font has no italic'}
          disabled={disabled || !hasItalic}
          onClick={() => onStyle({ italic: !style.italic })}
        >
          <TextItalicIcon size={16} weight="bold" aria-hidden="true" />
        </button>
      </div>
      <span className="toolbar-divider" aria-hidden="true" />

      <div className="text-style-group" role="group" aria-label="Colour">
        {TEXT_COLORS.map((color) => (
          <button
            key={color.value}
            type="button"
            className={style.color === color.value ? 'swatch is-on' : 'swatch'}
            style={{ color: color.value }}
            aria-pressed={style.color === color.value}
            aria-label={color.name}
            title={disabled ? NEEDS_ADD_TEXT : color.name}
            disabled={disabled}
            onClick={() => onStyle({ color: color.value })}
          />
        ))}
        <input
          type="color"
          className={isPreset ? 'swatch-custom' : 'swatch-custom is-on'}
          aria-label="Another colour"
          title={disabled ? NEEDS_ADD_TEXT : 'Another colour'}
          disabled={disabled}
          value={isPreset ? custom : style.color}
          // A click alone chooses the colour it shows; picking in the window that opens changes it.
          onClick={() => onStyle({ color: isPreset ? custom : style.color })}
          onChange={(event) => {
            setCustom(event.target.value);
            onStyle({ color: event.target.value });
          }}
        />
      </div>
    </div>
  );
}
