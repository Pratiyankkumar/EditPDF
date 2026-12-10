import { ArrowUUpLeftIcon, ArrowUUpRightIcon, MinusIcon, PlusIcon } from '@phosphor-icons/react';
import { HOME_URL } from '../links.ts';
import type { HistoryState, TextStyle } from '../pdf/protocol.ts';
import type { Tool } from '../textTools.ts';
import { zoomIn, zoomOut, zoomPercent } from '../zoom.ts';
import { Logo } from './Logo.tsx';
import { TextTools } from './TextTools.tsx';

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
  onTool(tool: Tool): void;
  onTextStyle(change: Partial<TextStyle>): void;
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

/** The bar above an open document: its name, and everything that can be done to it. */
export function Toolbar({
  fileName,
  unsaved,
  history,
  zoom,
  opening,
  saving,
  tool,
  textStyle,
  onTool,
  onTextStyle,
  onUndo,
  onRedo,
  onZoom,
  onFit,
  onOpenAnother,
  onDownload,
}: Props) {
  const smaller = zoomOut(zoom);
  const larger = zoomIn(zoom);
  const percent = zoomPercent(zoom);

  let hint = 'Click text to edit it, or drag it to move it.';
  if (unsaved) hint = 'Edited · not downloaded yet';
  else if (tool === 'add-text') hint = 'Click where the new text should go. Enter adds it, then drag it to move it.';

  return (
    <header className="toolbar">
      <div className="toolbar-main">
        <a className="toolbar-home" href={HOME_URL} aria-label="EditPDF home" title="EditPDF home">
          <Logo />
        </a>
        <div className="toolbar-file">
          <span className="toolbar-name" title={fileName}>
            {fileName}
          </span>
          <span className="toolbar-hint">{hint}</span>
        </div>
        <div className="toolbar-actions">
          <div className="toolbar-zoom" role="group" aria-label="Zoom">
            <button
              type="button"
              className="button is-icon"
              onClick={() => onZoom(smaller)}
              disabled={smaller === zoom}
              aria-label="Zoom out"
              title="Zoom out"
            >
              <MinusIcon size={16} weight="bold" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="button toolbar-zoom-level"
              onClick={onFit}
              aria-label={`Zoom ${percent}%. Fit the page to the window`}
              title="Fit the page to the window"
            >
              {percent}%
            </button>
            <button
              type="button"
              className="button is-icon"
              onClick={() => onZoom(larger)}
              disabled={larger === zoom}
              aria-label="Zoom in"
              title="Zoom in"
            >
              <PlusIcon size={16} weight="bold" aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            className="button is-icon"
            onClick={onUndo}
            disabled={!history.canUndo || opening}
            aria-label="Undo"
            title={`Undo (${UNDO_SHORTCUT})`}
          >
            <ArrowUUpLeftIcon size={18} weight="bold" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="button is-icon"
            onClick={onRedo}
            disabled={!history.canRedo || opening}
            aria-label="Redo"
            title={`Redo (${REDO_SHORTCUT})`}
          >
            <ArrowUUpRightIcon size={18} weight="bold" aria-hidden="true" />
          </button>
          <button type="button" className="button" onClick={onOpenAnother} disabled={opening || saving}>
            {opening ? 'Opening…' : 'Open another'}
          </button>
          <button type="button" className="button is-primary" onClick={onDownload} disabled={opening || saving}>
            {saving ? 'Preparing…' : 'Download PDF'}
          </button>
        </div>
      </div>
      <TextTools tool={tool} style={textStyle} onTool={onTool} onStyle={onTextStyle} />
    </header>
  );
}
