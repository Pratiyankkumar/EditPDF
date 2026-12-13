import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { CaretDownIcon, CheckIcon } from '@phosphor-icons/react';
import { findFamily, FONT_FAMILIES, type FontKind } from '../pdf/catalogue.ts';
import { loadWebFont, useWebFont, webFontFamily } from '../webFonts.ts';
import { tip } from './tip.ts';

interface Props {
  /** The family in use. */
  value: string;
  /** True when the font cannot be changed just now. */
  disabled?: boolean;
  /** What the button says of itself when the pointer rests on it, or null for nothing. */
  tip?: string | null;
  onChange(familyId: string): void;
}

const GROUPS: ReadonlyArray<{ kind: FontKind; label: string }> = [
  { kind: 'sans', label: 'Sans serif' },
  { kind: 'serif', label: 'Serif' },
  { kind: 'mono', label: 'Typewriter' },
  { kind: 'handwriting', label: 'Handwriting' },
];

/** The families in the order the menu lists them. */
const ORDERED = GROUPS.flatMap(({ kind }) => FONT_FAMILIES.filter((family) => family.kind === kind));

const MENU_WIDTH = 320;
/** Room kept between the menu and the edges of the window. */
const MENU_MARGIN = 12;

/** Fetches every family, so each can be shown in its own letters. Fonts already fetched cost nothing. */
function loadAll(): Promise<unknown> {
  return Promise.allSettled(ORDERED.map((family) => loadWebFont(family.id, false, false)));
}

/** A menu of the fonts new text can be written in, each named in its own letters. */
export function FontPicker({ value, disabled = false, tip: tipText = 'Font', onChange }: Props) {
  const [open, setOpen] = useState(false);
  // The font the arrow keys or the pointer are on, which Enter would choose.
  const [active, setActive] = useState(value);
  const [place, setPlace] = useState<CSSProperties>({});
  const [, setFontsShown] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const optionId = (familyId: string) => `${id}-${familyId}`;
  useWebFont(value, false, false);

  const show = () => {
    const box = button.current?.getBoundingClientRect();
    if (!box) return;
    const top = box.bottom + 4;
    setPlace({
      top,
      left: Math.max(MENU_MARGIN, Math.min(box.left, window.innerWidth - MENU_WIDTH - MENU_MARGIN)),
      width: MENU_WIDTH,
      maxHeight: window.innerHeight - top - MENU_MARGIN,
    });
    setActive(value);
    setOpen(true);
  };

  const hide = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) button.current?.focus();
  };

  const choose = (familyId: string) => {
    hide(true);
    if (familyId !== value) onChange(familyId);
  };

  useEffect(() => {
    if (!open) return;
    let closed = false;
    // The names are drawn again once their fonts have arrived.
    void loadAll().then(() => {
      if (!closed) setFontsShown((count) => count + 1);
    });
    list.current?.focus();

    const handlePointerDown = (event: PointerEvent) => {
      const inside = (element: HTMLElement | null) => event.target instanceof Node && element?.contains(event.target);
      if (!inside(root.current) && !inside(list.current)) setOpen(false);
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
      closed = true;
      document.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, id]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = ORDERED.findIndex((family) => family.id === active);
    const last = ORDERED.length - 1;
    let next: number | undefined;
    switch (event.key) {
      case 'ArrowDown':
        next = Math.min(last, index + 1);
        break;
      case 'ArrowUp':
        next = Math.max(0, index - 1);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        choose(active);
        return;
      case 'Escape':
        event.preventDefault();
        // Kept from the window, where Esc would also put the tool away.
        event.stopPropagation();
        hide(true);
        return;
      case 'Tab':
        hide(false);
        return;
      default:
        return;
    }
    event.preventDefault();
    setActive(ORDERED[next].id);
  };

  const current = findFamily(value);

  return (
    <div ref={root} className="font-picker">
      <button
        ref={button}
        type="button"
        className="field font-picker-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Font: ${current?.name ?? value}`}
        // With the menu open, the tip would lie on top of it.
        {...(tipText && !open ? tip(tipText) : null)}
        disabled={disabled}
        onPointerEnter={() => void loadAll()}
        onFocus={() => void loadAll()}
        onClick={() => (open ? hide(false) : show())}
        onKeyDown={(event) => {
          if (open || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
          event.preventDefault();
          show();
        }}
      >
        <span className="font-picker-name" style={{ fontFamily: webFontFamily(value) }}>
          {current?.name ?? value}
        </span>
        <CaretDownIcon size={12} weight="bold" aria-hidden="true" />
      </button>

      {/* Drawn at the top of the document, so that nothing the button sits in can cut the menu off. */}
      {open &&
        !disabled &&
        createPortal(
          <div
            ref={list}
            className="font-menu"
            style={place}
            role="listbox"
            tabIndex={-1}
            aria-label="Font"
            aria-activedescendant={optionId(active)}
            onKeyDown={handleKeyDown}
          >
            {GROUPS.map(({ kind, label }) => (
              <div key={kind} role="group" aria-labelledby={`${id}-${kind}`}>
                <div id={`${id}-${kind}`} className="font-menu-heading">
                  {label}
                </div>
                {ORDERED.filter((family) => family.kind === kind).map((family) => (
                  <div
                    key={family.id}
                    id={optionId(family.id)}
                    className={family.id === active ? 'font-option is-active' : 'font-option'}
                    role="option"
                    aria-selected={family.id === value}
                    aria-label={family.resembles ? `${family.name}, like ${family.resembles}` : family.name}
                    onPointerMove={() => setActive(family.id)}
                    onClick={() => choose(family.id)}
                  >
                    <span className="font-option-name" style={{ fontFamily: webFontFamily(family.id) }}>
                      {family.name}
                    </span>
                    {family.resembles && <span className="font-option-hint">like {family.resembles}</span>}
                    {family.id === value && (
                      <CheckIcon className="font-option-check" size={14} weight="bold" aria-hidden="true" />
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
