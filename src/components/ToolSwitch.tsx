import {
  CheckIcon,
  CursorTextIcon,
  EraserIcon,
  HighlighterIcon,
  PaintBrushBroadIcon,
  PencilSimpleIcon,
  TextTIcon,
  XIcon,
  type Icon,
} from '@phosphor-icons/react';
import type { Tool } from '../textTools.ts';
import { ShapeMenu } from './ShapeMenu.tsx';
import { tip } from './tip.ts';

interface Props {
  tool: Tool;
  onTool(tool: Tool): void;
}

interface ToolChoice {
  id: Tool;
  label: string;
  /** What the tool does, said under its name when the pointer rests on it. */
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
    about: 'Drag over something to cover it. It is hidden, not deleted from the file.',
    // A brush of correction fluid. The rubber is kept for the tool that rubs out.
    Icon: PaintBrushBroadIcon,
    iconOnly: true,
  },
  {
    id: 'highlight',
    label: 'Highlight',
    about: 'Drag across what you want to mark',
    Icon: HighlighterIcon,
    iconOnly: true,
  },
  { id: 'tick', label: 'Tick', about: 'Click where you want one', Icon: CheckIcon, iconOnly: true },
  { id: 'cross', label: 'Cross', about: 'Click where you want one', Icon: XIcon, iconOnly: true },
  {
    id: 'pen',
    label: 'Draw',
    about: 'Draw freehand with a mouse, a finger or a pen',
    Icon: PencilSimpleIcon,
    iconOnly: true,
  },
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
          {...tip(label, about)}
          onClick={() => onTool(id)}
        >
          <Icon size={18} weight="bold" aria-hidden="true" />
          {!iconOnly && <span className="tool-label">{label}</span>}
        </button>
      ))}
      <ShapeMenu tool={tool} onTool={onTool} />
      <button
        type="button"
        className={tool === 'eraser' ? 'tool is-icon is-active' : 'tool is-icon'}
        aria-pressed={tool === 'eraser'}
        aria-label="Eraser"
        {...tip('Eraser', 'Rub over what you drew to take it away')}
        onClick={() => onTool('eraser')}
      >
        <EraserIcon size={18} weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}
