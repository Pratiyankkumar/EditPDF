import { CursorTextIcon, TextTIcon, type Icon } from '@phosphor-icons/react';
import type { Tool } from '../textTools.ts';

interface Props {
  tool: Tool;
  onTool(tool: Tool): void;
}

const TOOLS: ReadonlyArray<{ id: Tool; label: string; about: string; Icon: Icon }> = [
  { id: 'edit-text', label: 'Edit text', about: 'Change or move the text already on the page', Icon: CursorTextIcon },
  { id: 'add-text', label: 'Add text', about: 'Write new text anywhere on the page', Icon: TextTIcon },
];

/** The choice of tool: what a click on the page does. */
export function ToolSwitch({ tool, onTool }: Props) {
  return (
    <div className="tool-switch" role="group" aria-label="Tool">
      {TOOLS.map(({ id, label, about, Icon }) => (
        <button
          key={id}
          type="button"
          className={tool === id ? 'tool is-active' : 'tool'}
          aria-pressed={tool === id}
          // The label is hidden on a narrow screen, so the name is given here too.
          aria-label={label}
          title={about}
          onClick={() => onTool(id)}
        >
          <Icon size={18} weight="bold" aria-hidden="true" />
          <span className="tool-label">{label}</span>
        </button>
      ))}
    </div>
  );
}
