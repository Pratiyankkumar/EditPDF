import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRightIcon,
  CaretDownIcon,
  CircleIcon,
  LineSegmentIcon,
  RectangleIcon,
  ShapesIcon,
  type Icon,
} from '@phosphor-icons/react';
import type { Tool } from '../textTools.ts';
import { tip } from './tip.ts';

interface Props {
  tool: Tool;
  onTool(tool: Tool): void;
}

type Shape = 'line' | 'arrow' | 'rect' | 'ellipse';

const SHAPES: ReadonlyArray<{ id: Shape; label: string; Icon: Icon }> = [
  { id: 'line', label: 'Line', Icon: LineSegmentIcon },
  { id: 'arrow', label: 'Arrow', Icon: ArrowUpRightIcon },
  { id: 'rect', label: 'Box', Icon: RectangleIcon },
  { id: 'ellipse', label: 'Circle', Icon: CircleIcon },
];

const MENU_WIDTH = 148;
const MENU_MARGIN = 8;

/**
 * The shapes that can be drawn, behind one button: a line, an arrow, a box
 * and a circle. The button opens a short menu of them, and shows the one in
 * hand while one is.
 */
export function ShapeMenu({ tool, onTool }: Props) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties>({});
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const inHand = SHAPES.find((shape) => shape.id === tool);
  const ButtonIcon = inHand?.Icon ?? ShapesIcon;

  const show = () => {
    const box = button.current?.getBoundingClientRect();
    if (!box) return;
    setPlace({
      top: box.bottom + 4,
      left: Math.max(MENU_MARGIN, Math.min(box.left, window.innerWidth - MENU_WIDTH - MENU_MARGIN)),
      width: MENU_WIDTH,
    });
    setOpen(true);
  };

  const hide = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) button.current?.focus();
  };

  const choose = (shape: Shape) => {
    hide(true);
    onTool(shape);
  };

  const items = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])];

  useEffect(() => {
    if (!open) return;
    // The keyboard goes to the shape in hand, or to the first.
    const all = items();
    (all.find((item) => item.getAttribute('aria-checked') === 'true') ?? all[0])?.focus();

    const handlePointerDown = (event: PointerEvent) => {
      const inside = (element: HTMLElement | null) => event.target instanceof Node && element?.contains(event.target);
      if (!inside(root.current) && !inside(menu.current)) setOpen(false);
    };
    const close = () => setOpen(false);
    // The menu is placed under the button once. If the bar the button is in is scrolled, the two would part company.
    const handleScroll = (event: Event) => {
      if (event.target instanceof Element && root.current && event.target.contains(root.current)) setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const all = items();
    const index = all.findIndex((item) => item === document.activeElement);
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        all[(index + step + all.length) % all.length]?.focus();
        break;
      }
      case 'Home':
        event.preventDefault();
        all[0]?.focus();
        break;
      case 'End':
        event.preventDefault();
        all[all.length - 1]?.focus();
        break;
      case 'Escape':
        // Esc closes the menu and nothing else: the tool in hand stays in hand.
        event.preventDefault();
        hide(true);
        break;
      case 'Tab':
        hide(false);
        break;
    }
  };

  return (
    <div className="shape-menu-root" ref={root}>
      <button
        ref={button}
        type="button"
        className={inHand ? 'tool is-icon has-menu is-active' : 'tool is-icon has-menu'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={inHand ? `Shapes: ${inHand.label}` : 'Shapes'}
        {...tip('Shapes', 'Draw a line, an arrow, a box or a circle')}
        onClick={() => (open ? hide(false) : show())}
      >
        <ButtonIcon size={18} weight="bold" aria-hidden="true" />
        <CaretDownIcon className="tool-caret" size={10} weight="bold" aria-hidden="true" />
      </button>

      {/* Drawn at the top of the document, so that nothing the button sits in can cut the menu off. */}
      {open &&
        createPortal(
          <div ref={menu} id={id} className="shape-menu" style={place} role="menu" aria-label="Shapes" onKeyDown={handleKeyDown}>
            {SHAPES.map(({ id: shape, label, Icon }) => (
              <button
                key={shape}
                type="button"
                className={shape === tool ? 'shape-menu-item is-on' : 'shape-menu-item'}
                role="menuitemradio"
                aria-checked={shape === tool}
                onClick={() => choose(shape)}
              >
                <Icon size={18} weight="bold" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
