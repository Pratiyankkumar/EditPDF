import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ArrowUUpLeftIcon, KeyboardIcon, PencilSimpleLineIcon, type Icon } from '@phosphor-icons/react';
import { SIGNATURE_COLORS, SIGNATURE_FONT_ID, type Stroke } from '../signature.ts';
import { drawStrokes, renderDrawn, renderTyped, type Signature } from '../signatureImage.ts';
import { loadWebFont } from '../webFonts.ts';

interface Props {
  /** The signature made last in this tab, offered again so it need not be made twice. */
  last: Signature | null;
  /** Called with a finished signature, to put it on a page. */
  onAdd(signature: Signature): void;
  onClose(): void;
}

/** How a signature is made. */
type Way = 'draw' | 'type';

const WAYS: ReadonlyArray<{ id: Way; label: string; Icon: Icon }> = [
  { id: 'draw', label: 'Draw', Icon: PencilSimpleLineIcon },
  { id: 'type', label: 'Type', Icon: KeyboardIcon },
];

/** The thickness of the pen, in CSS pixels on the pad. */
const PEN_WIDTH = 2.6;
/** The longest name a typed signature takes. */
const MAX_NAME_LENGTH = 60;

/**
 * A window for making a signature: drawn with a mouse, a finger or a pen, or
 * typed and written out in a handwriting font. Either way the result is ink
 * on nothing, which goes onto the page as an image.
 */
export function SignatureDialog({ last, onAdd, onClose }: Props) {
  const [way, setWay] = useState<Way>('draw');
  const [color, setColor] = useState(SIGNATURE_COLORS[0].value);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [name, setName] = useState('');
  // The typed name as it will go onto the page, once it has been written out.
  const [typed, setTyped] = useState<{ name: string; color: string; signature: Signature | undefined } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const pad = useRef<HTMLCanvasElement>(null);
  // The stroke being drawn. It joins the others when the pen is lifted.
  const drawing = useRef<Stroke | null>(null);
  // Whether the press now under way began on the dimmed page around the window.
  const pressedOutside = useRef(false);
  // Whether a signature is on its way to the page, so that a second Enter does not add it twice.
  const adding = useRef(false);
  const titleId = useId();

  // Opened as a modal window, which keeps the keyboard inside it and closes on Esc.
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  // The handwriting font is fetched at once, so it is there by the time a name is typed.
  useEffect(() => {
    loadWebFont(SIGNATURE_FONT_ID, false, false).catch(() => undefined);
  }, []);

  /** Draws the pad again: every finished stroke, and the one under way. */
  const paint = (finished: readonly Stroke[], inkColor: string) => {
    const canvas = pad.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const box = canvas.getBoundingClientRect();
    const pixelRatio = window.devicePixelRatio || 1;
    const width = Math.round(box.width * pixelRatio);
    const height = Math.round(box.height * pixelRatio);
    if (canvas.width !== width || canvas.height !== height) {
      // Setting the size also clears the canvas.
      canvas.width = width;
      canvas.height = height;
    } else {
      context.clearRect(0, 0, width, height);
    }
    const all = drawing.current ? [...finished, drawing.current] : finished;
    drawStrokes(context, all, inkColor, PEN_WIDTH, pixelRatio);
  };

  useEffect(() => {
    if (way !== 'draw') return;
    paint(strokes, color);
    // The pad changes size with the window, as when a phone is turned, and is drawn again to fit.
    const repaint = () => paint(strokes, color);
    window.addEventListener('resize', repaint);
    return () => window.removeEventListener('resize', repaint);
  }, [way, strokes, color]);

  // The typed name is written out a moment after the last key, and shown as it will look on the page.
  const trimmedName = name.trim();
  useEffect(() => {
    if (way !== 'type' || trimmedName === '') return;
    let stale = false;
    const timer = window.setTimeout(() => {
      void renderTyped(trimmedName, color).then((signature) => {
        if (!stale) setTyped({ name: trimmedName, color, signature });
      });
    }, 120);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [way, trimmedName, color]);
  const typedSignature =
    typed && typed.name === trimmedName && typed.color === color ? typed.signature : undefined;

  const pointOf = (event: { clientX: number; clientY: number }) => {
    const box = pad.current?.getBoundingClientRect();
    return { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) };
  };

  const startStroke = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = [pointOf(event)];
    paint(strokes, color);
  };

  const continueStroke = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const stroke = drawing.current;
    if (!stroke) return;
    // A fast pen reports several places between two frames; all of them are part of the line.
    const places = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const place of places.length > 0 ? places : [event]) stroke.push(pointOf(place));
    paint(strokes, color);
  };

  const finishStroke = () => {
    const stroke = drawing.current;
    if (!stroke) return;
    drawing.current = null;
    setStrokes((current) => [...current, stroke]);
  };

  const undoStroke = () => setStrokes((current) => current.slice(0, -1));

  const empty = way === 'draw' ? strokes.length === 0 : trimmedName === '';

  const add = async () => {
    if (empty || adding.current) return;
    adding.current = true;
    const signature =
      way === 'draw'
        ? renderDrawn(strokes, color, PEN_WIDTH)
        : (typedSignature ?? (await renderTyped(trimmedName, color)));
    adding.current = false;
    if (signature) onAdd(signature);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    // Keys pressed in this window are its own: they do not reach the document's shortcuts behind it.
    event.stopPropagation();
    const undo = (event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'z';
    if (undo && way === 'draw' && !(event.target instanceof HTMLInputElement)) {
      event.preventDefault();
      undoStroke();
    }
  };

  /**
   * A press on the dimmed page around the window closes it. The press has to
   * begin out there as well as end there: a signature that runs off the pad,
   * or a name selected with a sweep of the mouse, must not close the window.
   */
  const handlePointerDown = (event: ReactPointerEvent<HTMLDialogElement>) => {
    pressedOutside.current = event.target === event.currentTarget;
  };

  const handleClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget && pressedOutside.current) event.currentTarget.close();
    pressedOutside.current = false;
  };

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <div className="dialog-body">
        <h2 id={titleId} className="dialog-title">
          Add your signature
        </h2>

        {last && (
          <button
            type="button"
            className="signature-last"
            title="Put this signature on the page again"
            onClick={() => onAdd(last)}
          >
            <img src={last.url} alt="Your last signature" />
            <span>Use your last signature again</span>
          </button>
        )}

        <div className="signature-options">
          <div className="tool-switch" role="group" aria-label="How to sign">
            {WAYS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                className={way === id ? 'tool is-active' : 'tool'}
                aria-pressed={way === id}
                onClick={() => setWay(id)}
              >
                <Icon size={18} weight="bold" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="text-style-group" role="group" aria-label="Ink colour">
            {SIGNATURE_COLORS.map((ink) => (
              <button
                key={ink.value}
                type="button"
                className={color === ink.value ? 'swatch is-on' : 'swatch'}
                style={{ color: ink.value }}
                aria-pressed={color === ink.value}
                aria-label={ink.name}
                title={ink.name}
                onClick={() => setColor(ink.value)}
              />
            ))}
          </div>
        </div>

        {way === 'draw' ? (
          <>
            <div className="signature-pad">
              <canvas
                ref={pad}
                role="img"
                aria-label="Signing area. Draw your signature here with a mouse, a finger or a pen."
                onPointerDown={startStroke}
                onPointerMove={continueStroke}
                onPointerUp={finishStroke}
                onPointerCancel={finishStroke}
              />
              <span className="signature-line" aria-hidden="true" />
              {strokes.length === 0 && (
                <span className="signature-prompt" aria-hidden="true">
                  Sign here
                </span>
              )}
            </div>
            <div className="signature-pad-actions">
              <button
                type="button"
                className="button is-quiet has-icon"
                disabled={strokes.length === 0}
                onClick={undoStroke}
              >
                <ArrowUUpLeftIcon size={16} weight="bold" aria-hidden="true" />
                Undo stroke
              </button>
              <button
                type="button"
                className="button is-quiet"
                disabled={strokes.length === 0}
                onClick={() => setStrokes([])}
              >
                Clear
              </button>
            </div>
          </>
        ) : (
          <>
            <input
              type="text"
              className="field signature-name"
              aria-label="Your name"
              placeholder="Type your name"
              maxLength={MAX_NAME_LENGTH}
              autoComplete="name"
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void add();
              }}
            />
            <div className="signature-pad is-typed">
              {typedSignature && <img src={typedSignature.url} alt={`${trimmedName}, written by hand`} />}
              <span className="signature-line" aria-hidden="true" />
              {trimmedName === '' && (
                <span className="signature-prompt" aria-hidden="true">
                  Your name will be written here
                </span>
              )}
            </div>
          </>
        )}

        <div className="dialog-footer">
          <p className="dialog-note">Your signature is made on this device and is never uploaded.</p>
          <div className="dialog-actions">
            <button type="button" className="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button type="button" className="button is-primary" disabled={empty} onClick={() => void add()}>
              Add to page
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
