import { useState } from 'react';
import { CursorTextIcon, TextBIcon, TextItalicIcon, TextTIcon } from '@phosphor-icons/react';
import { findFamily, FONT_FAMILIES, type FontKind } from '../pdf/catalogue.ts';
import type { TextStyle } from '../pdf/protocol.ts';
import { TEXT_COLORS, TEXT_SIZES, type Tool } from '../textTools.ts';

interface Props {
  tool: Tool;
  style: TextStyle;
  onTool(tool: Tool): void;
  /** Changes some parts of the style, leaving the rest as they are. */
  onStyle(change: Partial<TextStyle>): void;
}

const DEFAULT_CUSTOM_COLOR = '#7c3aed';

const KIND_LABELS: ReadonlyArray<{ kind: FontKind; label: string }> = [
  { kind: 'sans', label: 'Sans serif' },
  { kind: 'serif', label: 'Serif' },
  { kind: 'mono', label: 'Typewriter' },
  { kind: 'handwriting', label: 'Handwriting' },
];

/** The second row of the toolbar: what a click on the page does, and how new text will look. */
export function TextTools({ tool, style, onTool, onStyle }: Props) {
  // The colour last picked that is not one of the ready-made ones. It stays on offer after another is chosen.
  const [custom, setCustom] = useState(DEFAULT_CUSTOM_COLOR);
  const adding = tool === 'add-text';
  const hasItalic = findFamily(style.fontId)?.hasItalic ?? false;
  const isPreset = TEXT_COLORS.some((color) => color.value === style.color);

  return (
    <div className="toolbar-tools">
      <div className="tool-switch" role="group" aria-label="Tool">
        <button
          type="button"
          className={adding ? 'tool' : 'tool is-active'}
          aria-pressed={!adding}
          onClick={() => onTool('edit-text')}
        >
          <CursorTextIcon size={16} weight="bold" aria-hidden="true" />
          Edit text
        </button>
        <button
          type="button"
          className={adding ? 'tool is-active' : 'tool'}
          aria-pressed={adding}
          onClick={() => onTool('add-text')}
        >
          <TextTIcon size={16} weight="bold" aria-hidden="true" />
          Add text
        </button>
      </div>

      {adding && (
        <div className="text-style" role="group" aria-label="How new text looks">
          <select
            className="field text-style-font"
            aria-label="Font"
            title="Font"
            value={style.fontId}
            onChange={(event) => onStyle({ fontId: event.target.value })}
          >
            {KIND_LABELS.map(({ kind, label }) => (
              <optgroup key={kind} label={label}>
                {FONT_FAMILIES.filter((family) => family.kind === kind).map((family) => (
                  <option key={family.id} value={family.id}>
                    {family.resembles ? `${family.name} (like ${family.resembles})` : family.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <select
            className="field text-style-size"
            aria-label="Size in points"
            title="Size in points"
            value={style.size}
            onChange={(event) => onStyle({ size: Number(event.target.value) })}
          >
            {TEXT_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>

          <div className="text-style-group">
            <button
              type="button"
              className={style.bold ? 'button is-icon is-on' : 'button is-icon'}
              aria-pressed={style.bold}
              aria-label="Bold"
              title="Bold"
              onClick={() => onStyle({ bold: !style.bold })}
            >
              <TextBIcon size={16} weight="bold" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={style.italic && hasItalic ? 'button is-icon is-on' : 'button is-icon'}
              aria-pressed={style.italic && hasItalic}
              aria-label="Italic"
              title={hasItalic ? 'Italic' : 'This font has no italic'}
              disabled={!hasItalic}
              onClick={() => onStyle({ italic: !style.italic })}
            >
              <TextItalicIcon size={16} weight="bold" aria-hidden="true" />
            </button>
          </div>

          <div className="text-style-group" role="group" aria-label="Colour">
            {TEXT_COLORS.map((color) => (
              <button
                key={color.value}
                type="button"
                className={style.color === color.value ? 'swatch is-on' : 'swatch'}
                style={{ color: color.value }}
                aria-pressed={style.color === color.value}
                aria-label={color.name}
                title={color.name}
                onClick={() => onStyle({ color: color.value })}
              />
            ))}
            <input
              type="color"
              className={isPreset ? 'swatch-custom' : 'swatch-custom is-on'}
              aria-label="Another colour"
              title="Another colour"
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
      )}
    </div>
  );
}
