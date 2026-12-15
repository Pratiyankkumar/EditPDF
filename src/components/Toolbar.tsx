import {
  ArrowUUpLeftIcon,
  ArrowUUpRightIcon,
  CheckIcon,
  CursorClickIcon,
  DownloadSimpleIcon,
  FolderOpenIcon,
  ImageIcon,
  SignatureIcon,
} from '@phosphor-icons/react';
import { HOME_URL } from '../links.ts';
import type { LineEdit, LineStyle } from '../lineStyle.ts';
import type { HistoryState, TextStyle } from '../pdf/protocol.ts';
import type { DrawnPick } from '../shapeTools.ts';
import type { Tool } from '../textTools.ts';
import { Logo } from './Logo.tsx';
import { useScrollEdges } from './scrollEdges.ts';
import { TextStyleControls } from './TextStyleControls.tsx';
import { tip } from './tip.ts';
import { ToolSwitch } from './ToolSwitch.tsx';
import { ZoomControl } from './ZoomControl.tsx';

interface Props {
  fileName: string;
  /** True when there are edits that have not been downloaded. */
  unsaved: boolean;
  history: HistoryState;
  /** CSS pixels per PDF point. */
  zoom: number;
  opening: boolean;
  saving: boolean;
  /** What a click on a page does. */
  tool: Tool;
  /** How text added to a page will look. */
  textStyle: TextStyle;
  /** The colour of the highlighter, written as #rrggbb. */
  highlightColor: string;
  /** How thick the pen that draws is, in PDF points. */
  strokeWidth: number;
  /** The line being edited, if one is, with the look chosen for it. */
  line: LineEdit | null;
  /** Something drawn that is chosen on a page, if anything is. */
  picked: DrawnPick | null;
  onTool(tool: Tool): void;
  /** Called to choose an image file to put on a page. */
  onAddImage(): void;
  /** Called to make a signature and put it on a page. */
  onSign(): void;
  onTextStyle(change: Partial<TextStyle>): void;
  onHighlightColor(color: string): void;
  onStrokeWidth(width: number): void;
  /** Changes some parts of how the line being edited is to look. */
  onLineStyle(change: Partial<LineStyle>): void;
  onUndo(): void;
  onRedo(): void;
  onZoom(zoom: number): void;
  onFit(): void;
  onOpenAnother(): void;
  onDownload(): void;
}

const IS_APPLE = /Mac|iPhone|iPad/.test(navigator.platform);
const UNDO_SHORTCUT = IS_APPLE ? '⌘Z' : 'Ctrl+Z';
const REDO_SHORTCUT = IS_APPLE ? '⇧⌘Z' : 'Ctrl+Y';

/** What to do with each tool, said in a line at the end of the bar. */
const HINTS: Record<Tool, string> = {
  'edit-text': 'Click any text to edit it. Drag anything you added to move it.',
  'add-text': 'Click the page to type. Press Enter to add the text, then drag it to move it.',
  whiteout: 'Drag to cover part of the page. It is hidden, not deleted from the file.',
  highlight: 'Drag across what you want to highlight.',
  tick: 'Click where you want a tick.',
  cross: 'Click where you want a cross.',
  pen: 'Drag to draw. Press Esc when you are done.',
  line: 'Drag to draw a line. Hold Shift to keep it level, upright or at 45°.',
  arrow: 'Drag towards what the arrow should point at. Hold Shift to keep it level, upright or at 45°.',
  rect: 'Drag to draw a box. Hold Shift for a square.',
  ellipse: 'Drag to draw a circle. Hold Shift to keep it perfectly round.',
  eraser: 'Rub over what you drew to take it away. Press Esc when you are done.',
};
/** Said in their place while a line is being edited. */
const EDITING_HINT = 'Type your change, or pick a font, size or colour for this line. Press Enter to keep it.';

/**
 * The bar above an open document, in two rows. The first is about the
 * document: which file it is, and getting it in and out. The second holds
 * everything that works on the pages, in groups, and every group is always
 * there: undo and redo, how large the pages are shown, the tools and what
 * can be added in one go (an image, a signature), and how what is added looks.
 *
 * On a phone the same parts are laid out in three rows, in `App.css`: undo and
 * redo go up into the first, the tools have the second, and how what is added
 * looks has the third.
 */
export function Toolbar({
  fileName,
  unsaved,
  history,
  zoom,
  opening,
  saving,
  tool,
  textStyle,
  highlightColor,
  strokeWidth,
  line,
  picked,
  onTool,
  onAddImage,
  onSign,
  onTextStyle,
  onHighlightColor,
  onStrokeWidth,
  onLineStyle,
  onUndo,
  onRedo,
  onZoom,
  onFit,
  onOpenAnother,
  onDownload,
}: Props) {
  // With no edits waiting and something to undo, the document on screen is the one last downloaded.
  const downloaded = !unsaved && history.canUndo;
  const openLabel = opening ? 'Opening…' : 'Open another';
  const downloadLabel = saving ? 'Preparing…' : 'Download PDF';
  const hint = line
    ? EDITING_HINT
    : picked
      ? `Drag the ${picked.name} to move it, or pick another colour or thickness for it.`
      : HINTS[tool];
  // Whichever of these scrolls sideways fades out at the side that has more: the whole bar, or on a phone the row of tools.
  const bar = useScrollEdges<HTMLDivElement>();
  const tools = useScrollEdges<HTMLDivElement>();

  return (
    <header className="toolbar">
      <div className="toolbar-main">
        <div className="toolbar-doc">
          <a className="toolbar-home" href={HOME_URL} aria-label="EditPDF home" {...tip('EditPDF home')}>
            <Logo />
          </a>
          <span className="toolbar-name" title={fileName}>
            {fileName}
          </span>
          <span className="toolbar-status-slot" role="status">
            {unsaved && (
              <span
                className="toolbar-status is-waiting"
                {...tip('Not downloaded yet', 'Your changes stay in this tab until you download the PDF')}
              >
                <span className="toolbar-status-dot" aria-hidden="true" />
                <span className="toolbar-status-label">Not downloaded yet</span>
              </span>
            )}
            {downloaded && (
              <span className="toolbar-status is-done" {...tip('Downloaded', 'The PDF you downloaded has every change')}>
                <CheckIcon size={12} weight="bold" aria-hidden="true" />
                <span className="toolbar-status-label">Downloaded</span>
              </span>
            )}
          </span>
        </div>

        <div className="toolbar-actions">
          <button
            type="button"
            className="button is-quiet has-icon toolbar-open"
            onClick={onOpenAnother}
            disabled={opening || saving}
            // The label is hidden on a narrow screen, so the name is given here too.
            aria-label={opening ? openLabel : 'Open another PDF'}
            {...tip('Open another PDF')}
          >
            <FolderOpenIcon size={18} weight="bold" aria-hidden="true" />
            <span className="button-label">{openLabel}</span>
          </button>
          <button
            type="button"
            className="button is-primary has-icon toolbar-download"
            onClick={onDownload}
            disabled={opening || saving}
            aria-label={downloadLabel}
            {...tip('Download PDF', 'A new file with your changes. The one you opened is left as it is.')}
          >
            <DownloadSimpleIcon size={18} weight="bold" aria-hidden="true" />
            <span className="button-label">{downloadLabel}</span>
          </button>
        </div>
      </div>

      <div ref={bar} className="toolbar-bar">
        <div className="toolbar-history" role="group" aria-label="Undo and redo">
          <button
            type="button"
            className="icon-button"
            onClick={onUndo}
            disabled={!history.canUndo || opening}
            aria-label="Undo"
            {...tip(`Undo (${UNDO_SHORTCUT})`)}
          >
            <ArrowUUpLeftIcon size={18} weight="bold" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={onRedo}
            disabled={!history.canRedo || opening}
            aria-label="Redo"
            {...tip(`Redo (${REDO_SHORTCUT})`)}
          >
            <ArrowUUpRightIcon size={18} weight="bold" aria-hidden="true" />
          </button>
        </div>
        <span className="toolbar-divider" aria-hidden="true" />

        <ZoomControl zoom={zoom} onZoom={onZoom} onFit={onFit} />
        <span className="toolbar-divider" aria-hidden="true" />

        <div ref={tools} className="toolbar-tools">
          <ToolSwitch tool={tool} onTool={onTool} />
          <button
            type="button"
            className="button is-quiet has-icon toolbar-insert"
            onClick={onAddImage}
            disabled={opening}
            // The label is hidden on a narrow screen, so the name is given here too.
            aria-label="Add image"
            {...tip('Add image', 'Pick one from this device. You can also drop one on a page.')}
          >
            <ImageIcon size={18} weight="bold" aria-hidden="true" />
            <span className="button-label">Image</span>
          </button>
          <button
            type="button"
            className="button is-quiet has-icon toolbar-insert"
            onClick={onSign}
            disabled={opening}
            aria-label="Sign"
            aria-haspopup="dialog"
            {...tip('Sign', 'Draw or type your signature and put it on a page')}
          >
            <SignatureIcon size={18} weight="bold" aria-hidden="true" />
            <span className="button-label">Sign</span>
          </button>
        </div>
        <span className="toolbar-divider" aria-hidden="true" />

        {/* Always in view, so it is plain what can be chosen; in use only with a tool it has something to say about. */}
        <TextStyleControls
          style={textStyle}
          tool={tool}
          highlightColor={highlightColor}
          strokeWidth={strokeWidth}
          line={line}
          picked={picked}
          onStyle={onTextStyle}
          onHighlightColor={onHighlightColor}
          onStrokeWidth={onStrokeWidth}
          onLineStyle={onLineStyle}
        />

        {/* Cut short when the bar has little room left, so the whole of it is also there on hover. */}
        <p className="toolbar-hint" title={hint}>
          <CursorClickIcon size={16} aria-hidden="true" />
          <span>{hint}</span>
        </p>
      </div>
    </header>
  );
}
