import type { FontFamily } from './catalogue.ts';
import type { DrawKind, ItemKind, ShapeKind } from './shapeKinds.ts';

/** Size of a page in PDF points. */
export interface PageSize {
  width: number;
  height: number;
}

/** A piece of editable text, positioned in CSS pixels from the page's top-left corner. */
export interface RunView {
  id: number;
  text: string;
  editable: boolean;
  /** True when the text can be moved to another place on its page. */
  movable: boolean;
  /** True for text the editor added, as opposed to text the PDF came with. */
  added: boolean;
  /** Where the text comes in the page's drawing order: whatever has a higher number is drawn over it. */
  order: number;
  /** Which edge stays put when the text changes length. */
  anchor: 'left' | 'right' | 'center';
  x: number;
  y: number;
  width: number;
  height: number;
  /** Distance from the top of the page to the text baseline. */
  baseline: number;
  fontSize: number;
  family: FontFamily;
  /** Set when the text is in one of the editor's own fonts: the id of that font in the catalogue. */
  fontId?: string;
  bold: boolean;
  italic: boolean;
  /** CSS colour of the text. */
  color: string;
}

/** An image or a shape the editor added, positioned in CSS pixels from the page's top-left corner. */
export interface ItemView {
  id: number;
  kind: ItemKind;
  /** Where the item comes in the page's drawing order: whatever has a higher number is drawn over it. */
  order: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Set for something drawn with the pen or a shape tool. Its box is then where its ink falls. */
  draw?: DrawnView;
}

/** What the page on screen needs to know of something drawn, to take hold of it and to show it being moved. */
export interface DrawnView {
  /** Its path as SVG reads one, in CSS pixels from the page's top-left corner. */
  path: string;
  /** The thickness of the pen, in CSS pixels. */
  width: number;
  /** The same in PDF points, as it was chosen. */
  pen: number;
  /** Written as #rrggbb. */
  color: string;
  /** For a line or an arrow: x and y of where it starts, then of where it ends or points, in CSS pixels. */
  ends?: [number, number, number, number];
}

/**
 * A picture on its way into a PDF: a whole JPEG file, or bare pixels as red,
 * green, blue and alpha, row by row from the top.
 */
export type ImagePayload =
  | { kind: 'jpeg'; bytes: ArrayBuffer }
  | { kind: 'pixels'; rgba: ArrayBuffer; width: number; height: number };

/** How new text should look. */
export interface TextStyle {
  /** The id of a font family in the catalogue. */
  fontId: string;
  bold: boolean;
  italic: boolean;
  /** Size in PDF points. */
  size: number;
  /** Written as #rrggbb. */
  color: string;
}

/**
 * A change to how a line of text already on a page looks, made when it is
 * edited. Whatever is left out stays as it is.
 */
export interface TextRestyle {
  /** One of the editor's fonts to set the line in, in place of the font it has. */
  font?: {
    /** The id of a font family in the catalogue. */
    fontId: string;
    bold: boolean;
    italic: boolean;
  };
  /** Size in PDF points. */
  size?: number;
  /** Written as #rrggbb. */
  color?: string;
}

/** Everything needed to show one page. */
export interface PageSnapshot {
  pageIndex: number;
  /** Changes every time the page is edited; edits must quote the revision they were made against. */
  revision: number;
  /** True when an edit to this page was refused for altering other parts of it. None of its text can be edited. */
  locked: boolean;
  /** Size of the rendered image in device pixels. */
  pixelWidth: number;
  pixelHeight: number;
  /** RGBA pixels. */
  pixels: ArrayBuffer;
  runs: RunView[];
  /** The images and shapes the editor added to the page, in the order they are drawn. */
  items: ItemView[];
}

export interface EditSummary {
  /** The font the line had, the closest match because that one lacked a letter, or one the user chose for it. */
  font: 'original' | 'substitute' | 'chosen';
  missingCharacters: string[];
  substituteName?: string;
}

/** What undo and redo can do, and which state of the document is current. */
export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
  /** Identifies the document's content: equal ids mean identical documents. */
  stateId: number;
}

export type WorkerRequest =
  | { type: 'open'; bytes: ArrayBuffer }
  | { type: 'page'; pageIndex: number; zoom: number; pixelRatio: number }
  | {
      type: 'edit';
      pageIndex: number;
      runId: number;
      revision: number;
      text: string;
      /** Another font, size or colour for the line, when it is to have one. */
      restyle?: TextRestyle;
      zoom: number;
      pixelRatio: number;
    }
  | {
      type: 'addText';
      pageIndex: number;
      /** Where the text's baseline starts, in PDF points from the top-left corner of the page as shown. */
      x: number;
      y: number;
      text: string;
      style: TextStyle;
      zoom: number;
      pixelRatio: number;
    }
  | {
      type: 'move';
      pageIndex: number;
      runId: number;
      revision: number;
      /** How far to move the text, in PDF points as the page is shown: right and down are positive. */
      dx: number;
      dy: number;
      zoom: number;
      pixelRatio: number;
    }
  | {
      type: 'addImage';
      pageIndex: number;
      image: ImagePayload;
      /** The rectangle the picture fills, in PDF points from the top-left corner of the page as shown. */
      x: number;
      y: number;
      width: number;
      height: number;
      zoom: number;
      pixelRatio: number;
    }
  | {
      type: 'addShape';
      pageIndex: number;
      kind: ShapeKind;
      /** Written as #rrggbb. */
      color: string;
      /** The rectangle the shape fills, in PDF points from the top-left corner of the page as shown. */
      x: number;
      y: number;
      width: number;
      height: number;
      zoom: number;
      pixelRatio: number;
    }
  | {
      type: 'addDrawing';
      pageIndex: number;
      kind: DrawKind;
      /** Written as #rrggbb. */
      color: string;
      /** The thickness of the pen, in PDF points. */
      width: number;
      /**
       * x and y in turn, in PDF points from the top-left corner of the page as
       * shown: every point of a freehand line, the two ends of a line or an
       * arrow, or two opposite corners of a box or of the box a circle fills.
       */
      points: number[];
      zoom: number;
      pixelRatio: number;
    }
  | {
      type: 'moveItemEnds';
      pageIndex: number;
      itemId: number;
      revision: number;
      /** x and y of where the line or arrow is to start, then of where it is to end or point, in PDF points. */
      ends: [number, number, number, number];
      zoom: number;
      pixelRatio: number;
    }
  | {
      type: 'moveItem';
      pageIndex: number;
      itemId: number;
      revision: number;
      /** The rectangle the image or shape is to fill, in PDF points from the top-left corner of the page as shown. */
      x: number;
      y: number;
      width: number;
      height: number;
      zoom: number;
      pixelRatio: number;
    }
  | {
      type: 'restyleItem';
      pageIndex: number;
      itemId: number;
      revision: number;
      /** Another colour for something drawn, written as #rrggbb. Left out, the colour stays. */
      color?: string;
      /** Another thickness for its pen, in PDF points. Left out, the pen stays. */
      width?: number;
      zoom: number;
      pixelRatio: number;
    }
  | {
      type: 'erase';
      pageIndex: number;
      /** x and y in turn, in PDF points from the top-left corner of the page as shown: where the middle of the rubber went. */
      points: number[];
      /** How far the rubber reaches from its middle, in PDF points. */
      radius: number;
      zoom: number;
      pixelRatio: number;
    }
  | { type: 'removeItem'; pageIndex: number; itemId: number; revision: number; zoom: number; pixelRatio: number }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'save' };

export interface WorkerResults {
  open: { pages: PageSize[]; history: HistoryState };
  page: PageSnapshot;
  edit: { summary: EditSummary; snapshot: PageSnapshot; history: HistoryState };
  addText: { snapshot: PageSnapshot; history: HistoryState };
  move: { snapshot: PageSnapshot; history: HistoryState };
  addImage: { snapshot: PageSnapshot; history: HistoryState };
  addShape: { snapshot: PageSnapshot; history: HistoryState };
  addDrawing: { snapshot: PageSnapshot; history: HistoryState };
  moveItemEnds: { snapshot: PageSnapshot; history: HistoryState };
  moveItem: { snapshot: PageSnapshot; history: HistoryState };
  restyleItem: { snapshot: PageSnapshot; history: HistoryState };
  /** `erased` is how many drawings the rubber touched. When it is none, nothing was changed. */
  erase: { erased: number; snapshot: PageSnapshot; history: HistoryState };
  removeItem: { snapshot: PageSnapshot; history: HistoryState };
  /** `pageIndex` is the page that changed, or null when there was nothing to undo or redo. */
  undo: { pageIndex: number | null; history: HistoryState };
  redo: { pageIndex: number | null; history: HistoryState };
  /** `stateId` says which state of the document the bytes hold. */
  save: { bytes: ArrayBuffer; stateId: number };
}

/** Machine-readable reason for a failure, so the interface can word its own message. */
export type FailureCode =
  | 'password-protected'
  | 'not-a-pdf'
  | 'unsupported-characters'
  | 'unreadable-image'
  | 'stale-page'
  | 'page-damage'
  | 'unknown';

export interface WorkerFailure {
  code: FailureCode;
  message: string;
  /** For 'unsupported-characters': the characters that cannot be drawn. */
  characters?: string[];
}

export type WorkerResponse =
  | { id: number; ok: true; result: WorkerResults[keyof WorkerResults] }
  | { id: number; ok: false; failure: WorkerFailure };
