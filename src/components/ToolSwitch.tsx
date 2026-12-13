import {
  CheckIcon,
  CursorTextIcon,
  EraserIcon,
  HighlighterIcon,
  TextTIcon,
  XIcon,
  type Icon,
} from '@phosphor-icons/react';
import type { Tool } from '../textTools.ts';

interface Props {
  tool: Tool;
  onTool(tool: Tool): void;
}

interface ToolChoice {
  id: Tool;
  label: string;
  about: string;
  Icon: Icon;
  /** True for a tool shown by its icon alone, whatever room there is. Its name is still read out, and shown on hover. */
  iconOnly?: boolean;
}

const TOOLS: readonly ToolChoice[] = [
  { id: 'edit-text', label: 'Edit text', about: 'Change or move what is on the page', Icon: CursorTextIcon },
  { id: 'add-text', label: 'Add text', about: 'Write new text anywhere on the page', Icon: TextTIcon },
  {
    id: 'whiteout',
    label: 'Whiteout',
    about: 'Whiteout: drag to cover part of the page. What is under it is hidden, not deleted from the file.',
    Icon: EraserIcon,
    iconOnly: true,
  },
  {
    id: 'highlight',
    label: 'Highlight',
    about: 'Highlight: drag across the part of the page to mark',
    Icon: HighlighterIcon,
    iconOnly: true,
  },
  { id: 'tick', label: 'Tick', about: 'Tick: click where you want one', Icon: CheckIcon, iconOnly: true },
  { id: 'cross', label: 'Cross', about: 'Cross: click where you want one', Icon: XIcon, iconOnly: true },
];

/** The choice of tool: what a click on the page does. */
export function ToolSwitch({ tool, onTool }: Props) {
  return (
    <div className="tool-switch" role="group" aria-label="Tool">
      {TOOLS.map(({ id, label, about, Icon, iconOnly }) => (
        <button
          key={id}
          type="button"
          className={['tool', tool === id && 'is-active', iconOnly && 'is-icon'].filter(Boolean).join(' ')}
          aria-pressed={tool === id}
          // The label is hidden on a narrow screen, or not shown at all, so the name is given here too.
          aria-label={label}
          title={about}
          onClick={() => onTool(id)}
        >
          <Icon size={18} weight="bold" aria-hidden="true" />
          {!iconOnly && <span className="tool-label">{label}</span>}
        </button>
      ))}
    </div>
  );
}
