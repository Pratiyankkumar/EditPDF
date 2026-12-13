import { MAX_TEXT_SIZE, MIN_TEXT_SIZE, parseColor, placeText, prepareText, type TextPosition } from './add.ts';
import { addPageCoverage, analysePage, emSize, type CoverageMap, type PageAnalysis, type Run } from './analysis.ts';
import { countChangedPixels, type PixelRect } from './compare.ts';
import { applyRunEdit, UnsupportedCharactersError, type EditOutcome, type Restyle } from './edit.ts';
import { applyRunMove, type MoveDistance } from './move.ts';
import {
  openDocument,
  pageToView,
  readFontTraits,
  renderPage,
  saveDocument,
  type Bounds,
  type Engine,
  type OpenDocument,
} from './engine.ts';
import { recogniseFace, resolveFace } from './catalogue.ts';
import { classifyFont, EmbeddedFonts, FontFiles, type FontLoader, type FontStyle } from './fonts.ts';
import { placeImage, type ImageSource } from './image.ts';
import {
  checkRect,
  moveItem,
  readAddedItems,
  removeItem,
  type AddedItem,
  type ItemContext,
  type ViewRect,
} from './item.ts';
import type { HistoryState, ItemView, PageSize, PageSnapshot, RunView, TextRestyle, TextStyle } from './protocol.ts';
import { eraseDrawings, moveDrawing, moveEnds, pathWithPen, placeDrawing, restyleDrawing, rubbedBy } from './draw.ts';
import { drawingPath, inkRect, svgPath } from './drawing.ts';
import { placeShape } from './shape.ts';
import { hasEnds, isDrawn, type DrawKind, type ShapeKind } from './shapeKinds.ts';

/** Largest image the editor will render for one page, in pixels. */
const MAX_PAGE_PIXELS = 24_000_000;

// How far the clickable box reaches above and below the baseline, in ems.
// Letter shapes vary, so the box comes from the font size, not the ink.
const BOX_ASCENT_EM = 0.78;
const BOX_DESCENT_EM = 0.24;

/** How much memory the undo history may hold before the oldest steps are dropped. */
const DEFAULT_HISTORY_BYTES = 256 * 1024 * 1024;

// After each edit the page is read back from the saved file and compared with
// how it looked before, at this many pixels per PDF point (fewer on huge pages).
const CHECK_SCALE = 1.5;
const MAX_CHECK_PIXELS = 2_000_000;
// Room left around the redrawn text for the soft edges of its letters.
const CHECK_MARGIN_EM = 0.25;
const CHECK_MARGIN_PIXELS = 2;
// Room left around an image or a shape for the soft edge it gets when it does not fall on whole pixels, in PDF points.
const ITEM_CHECK_MARGIN = 1;

/** The furthest a rubber may reach from its middle, in PDF points, and the most points one rub may pass through. */
const MAX_RUBBER_RADIUS = 100;
const MAX_RUBBER_POINTS = 20_000;

/** Thrown when an edit refers to a version of the page that has since changed. */
export class StalePageError extends Error {
  constructor() {
    super('The page changed since this text was read');
    this.name = 'StalePageError';
  }
}

/**
 * Thrown when saving an edit would have altered other parts of the page.
 * The edit is not made, and the page's text is locked from then on.
 */
export class PageDamageError extends Error {
  /** How many pixels away from the edited text came out different. */
  readonly changedPixels: number;

  constructor(changedPixels: number) {
    super('Saving this change would alter other parts of the page');
    this.name = 'PageDamageError';
    this.changedPixels = changedPixels;
  }
}

interface LoadedPage {
  handle: number;
  revision: number;
  analysis: PageAnalysis | undefined;
  /** The images and shapes the editor added to the page, once they have been looked for. */
  items: AddedItem[] | undefined;
}

/** A state of the document that undo or redo can return to. */
interface HistoryStep {
  /** The whole document as it was in that state. */
  bytes: Uint8Array;
  stateId: number;
  /** The page that differs between that state and the one next to it. */
  pageIndex: number;
}

export interface SessionOptions {
  /** Memory the undo history may use, in bytes. */
  historyBytes?: number;
}

/** One open PDF: reads its pages, applies edits and saves the result. */
export class DocumentSession {
  readonly pageSizes: PageSize[];
  private readonly engine: Engine;
  private readonly fontFiles: FontFiles;
  private document: OpenDocument;
  private fonts: EmbeddedFonts;
  private readonly coverage: CoverageMap = new Map();
  private readonly pages = new Map<number, LoadedPage>();
  private readonly styleByFontKey = new Map<string, FontStyle & { fontId?: string }>();
  /** Pages where an edit was refused because rewriting the page damages it, with how many pixels changed. */
  private readonly damagedByEditing = new Map<number, number>();

  // Undo works on whole documents: each step holds the complete file as it was,
  // so going back gives exactly the earlier document rather than an approximation.
  private readonly past: HistoryStep[] = [];
  private readonly future: HistoryStep[] = [];
  private readonly historyBytes: number;
  /** The current document as bytes, when it has not changed since they were made. */
  private currentBytes: Uint8Array | undefined;
  private stateId = 0;
  private lastStateId = 0;
  // Page revisions are never reused, so a snapshot from before an undo cannot
  // be mistaken for the page as it is afterwards.
  private nextRevision = 0;

  private constructor(
    engine: Engine,
    document: OpenDocument,
    bytes: Uint8Array,
    loadFont: FontLoader,
    options: SessionOptions,
  ) {
    this.engine = engine;
    this.fontFiles = new FontFiles(loadFont);
    this.document = document;
    this.fonts = new EmbeddedFonts(engine, document.doc, this.fontFiles);
    this.currentBytes = bytes;
    this.historyBytes = options.historyBytes ?? DEFAULT_HISTORY_BYTES;

    // Every page is read once up front, to learn which characters each font can draw.
    const pageCount = engine.FPDF_GetPageCount(document.doc);
    this.pageSizes = [];
    for (let i = 0; i < pageCount; i++) {
      const page = engine.FPDF_LoadPage(document.doc, i);
      this.pageSizes.push({ width: engine.FPDF_GetPageWidthF(page), height: engine.FPDF_GetPageHeightF(page) });
      const textPage = engine.FPDFText_LoadPage(page);
      addPageCoverage(engine, textPage, this.coverage);
      engine.FPDFText_ClosePage(textPage);
      engine.FPDF_ClosePage(page);
    }
  }

  /**
   * Opens a PDF. Throws PdfOpenError if it is password-protected or unreadable.
   * The session keeps `bytes` as the first undo state, so the caller must not change them.
   */
  static open(engine: Engine, bytes: Uint8Array, loadFont: FontLoader, options: SessionOptions = {}): DocumentSession {
    return new DocumentSession(engine, openDocument(engine, bytes), bytes, loadFont, options);
  }

  /** What undo and redo can do now, and which state of the document this is. */
  get history(): HistoryState {
    return { canUndo: this.past.length > 0, canRedo: this.future.length > 0, stateId: this.stateId };
  }

  private loadPage(pageIndex: number): LoadedPage {
    let page = this.pages.get(pageIndex);
    if (!page) {
      if (pageIndex < 0 || pageIndex >= this.pageSizes.length) throw new Error(`There is no page ${pageIndex + 1}`);
      const handle = this.engine.FPDF_LoadPage(this.document.doc, pageIndex);
      if (!handle) throw new Error(`Page ${pageIndex + 1} could not be read`);
      page = { handle, revision: this.nextRevision++, analysis: undefined, items: undefined };
      this.pages.set(pageIndex, page);
    }
    return page;
  }

  private analyse(page: LoadedPage): PageAnalysis {
    if (!page.analysis) {
      const textPage = this.engine.FPDFText_LoadPage(page.handle);
      try {
        // Edits can introduce new fonts and characters, so coverage is refreshed too.
        addPageCoverage(this.engine, textPage, this.coverage);
        page.analysis = analysePage(this.engine, page.handle, textPage);
      } finally {
        this.engine.FPDFText_ClosePage(textPage);
      }
    }
    return page.analysis;
  }

  private itemsOn(pageIndex: number, page: LoadedPage): AddedItem[] {
    const size = this.pageSizes[pageIndex];
    page.items ??= readAddedItems(this.engine, page.handle, size.width, size.height);
    return page.items;
  }

  private itemContext(pageIndex: number, page: LoadedPage): ItemContext {
    const size = this.pageSizes[pageIndex];
    return {
      engine: this.engine,
      doc: this.document.doc,
      page: page.handle,
      viewWidth: size.width,
      viewHeight: size.height,
    };
  }

  private describeRun(
    page: LoadedPage,
    run: Run,
    locked: boolean,
    viewWidth: number,
    viewHeight: number,
    zoom: number,
  ): RunView {
    const object = run.segments[0].object;
    const em = emSize(object);
    const top = Math.max(run.top, run.originY + BOX_ASCENT_EM * em);
    const bottom = Math.min(run.bottom, run.originY - BOX_DESCENT_EM * em);
    const topLeft = pageToView(this.engine, page.handle, viewWidth, viewHeight, run.left, top);
    const bottomRight = pageToView(this.engine, page.handle, viewWidth, viewHeight, run.right, bottom);
    const baseline = pageToView(this.engine, page.handle, viewWidth, viewHeight, run.originX, run.originY);

    let style = this.styleByFontKey.get(object.fontKey);
    if (!style) {
      const traits = readFontTraits(this.engine, object.font);
      const face = recogniseFace(traits.name);
      // One of the editor's own fonts is described exactly; any other is judged by its name and flags.
      style = face
        ? { family: face.family, bold: face.bold, italic: face.italic, fontId: face.familyId }
        : classifyFont(traits);
      this.styleByFontKey.set(object.fontKey, style);
    }
    const color = object.color ?? { red: 0, green: 0, blue: 0, alpha: 255 };

    return {
      id: run.id,
      text: run.text,
      editable: run.editable && !locked,
      movable: run.editable && run.whole && !locked,
      added: run.added,
      order: Math.max(...run.segments.map((segment) => segment.object.index)),
      anchor: run.anchor,
      x: Math.min(topLeft.x, bottomRight.x),
      y: Math.min(topLeft.y, bottomRight.y),
      width: Math.abs(bottomRight.x - topLeft.x),
      height: Math.abs(bottomRight.y - topLeft.y),
      baseline: baseline.y,
      fontSize: em * zoom,
      family: style.family,
      fontId: style.fontId,
      bold: style.bold,
      italic: style.italic,
      color: `rgba(${color.red}, ${color.green}, ${color.blue}, ${(color.alpha / 255).toFixed(3)})`,
    };
  }

  /** Renders a page and lists its editable text. `zoom` is CSS pixels per PDF point. */
  snapshot(pageIndex: number, zoom: number, pixelRatio: number): PageSnapshot {
    const page = this.loadPage(pageIndex);
    const size = this.pageSizes[pageIndex];
    const viewWidth = size.width * zoom;
    const viewHeight = size.height * zoom;

    const maxRatio = Math.sqrt(MAX_PAGE_PIXELS / (viewWidth * viewHeight));
    const ratio = Math.min(pixelRatio, maxRatio);
    const pixelWidth = Math.max(1, Math.round(viewWidth * ratio));
    const pixelHeight = Math.max(1, Math.round(viewHeight * ratio));

    const analysis = this.analyse(page);
    const locked = this.damagedByEditing.has(pageIndex);
    return {
      pageIndex,
      revision: page.revision,
      locked,
      pixelWidth,
      pixelHeight,
      pixels: renderPage(this.engine, page.handle, pixelWidth, pixelHeight).buffer,
      runs: analysis.runs.map((run) => this.describeRun(page, run, locked, viewWidth, viewHeight, zoom)),
      items: this.itemsOn(pageIndex, page).map(
        (item, id): ItemView => ({
          id,
          kind: item.kind,
          order: item.order,
          x: item.rect.x * zoom,
          y: item.rect.y * zoom,
          width: item.rect.width * zoom,
          height: item.rect.height * zoom,
          ...(item.drawn && {
            draw: {
              path: svgPath(item.drawn.path, zoom),
              width: item.drawn.width * zoom,
              pen: item.drawn.width,
              color: item.drawn.color,
              ends: item.drawn.ends && (item.drawn.ends.map((value) => value * zoom) as [number, number, number, number]),
            },
          }),
        }),
      ),
    };
  }

  /** The size of the image used to check an edit to a page. */
  private checkSize(pageIndex: number): { width: number; height: number } {
    const size = this.pageSizes[pageIndex];
    const scale = Math.min(CHECK_SCALE, Math.sqrt(MAX_CHECK_PIXELS / (size.width * size.height)));
    return {
      width: Math.max(1, Math.round(size.width * scale)),
      height: Math.max(1, Math.round(size.height * scale)),
    };
  }

  /**
   * Reads a page back from saved bytes and counts the pixels that differ from
   * `reference` outside the areas an edit redrew. The page is opened afresh
   * because the damage a save can do only shows once the file is read again.
   */
  private countCollateralChanges(
    saved: Uint8Array,
    pageIndex: number,
    reference: Uint8ClampedArray,
    areas: Bounds[],
    margin: number,
  ): number {
    const { engine } = this;
    const { width, height } = this.checkSize(pageIndex);
    const reopened = openDocument(engine, saved);
    try {
      const page = engine.FPDF_LoadPage(reopened.doc, pageIndex);
      if (!page) throw new Error('The edited page could not be read back');
      try {
        const ignore = areas.map((area): PixelRect => {
          const corners = [
            pageToView(engine, page, width, height, area.left - margin, area.top + margin),
            pageToView(engine, page, width, height, area.right + margin, area.bottom - margin),
          ];
          return {
            left: Math.floor(Math.min(corners[0].x, corners[1].x)) - CHECK_MARGIN_PIXELS,
            top: Math.floor(Math.min(corners[0].y, corners[1].y)) - CHECK_MARGIN_PIXELS,
            right: Math.ceil(Math.max(corners[0].x, corners[1].x)) + CHECK_MARGIN_PIXELS,
            bottom: Math.ceil(Math.max(corners[0].y, corners[1].y)) + CHECK_MARGIN_PIXELS,
          };
        });
        return countChangedPixels(reference, renderPage(engine, page, width, height), width, height, ignore);
      } finally {
        engine.FPDF_ClosePage(page);
      }
    } finally {
      reopened.close();
    }
  }

  /**
   * Replaces the text of one run, and gives it another font, size or colour
   * if `restyle` asks for one. `revision` must match the snapshot the run came from.
   * Throws PageDamageError, leaving the document as it was, if the saved page
   * would differ anywhere other than the edited text.
   */
  async edit(
    pageIndex: number,
    runId: number,
    revision: number,
    text: string,
    restyle: TextRestyle = {},
  ): Promise<EditOutcome> {
    const page = this.loadPage(pageIndex);
    const run = page.revision === revision ? this.analyse(page).runs[runId] : undefined;
    if (!run) throw new StalePageError();

    // Checked first: a look that cannot be given is turned away with the document untouched.
    const look: Restyle = {};
    if (restyle.font) look.face = resolveFace(restyle.font.fontId, restyle.font.bold, restyle.font.italic);
    if (restyle.size !== undefined) {
      if (!Number.isFinite(restyle.size) || restyle.size < MIN_TEXT_SIZE || restyle.size > MAX_TEXT_SIZE) {
        throw new Error(`Text can be from ${MIN_TEXT_SIZE} to ${MAX_TEXT_SIZE} points in size`);
      }
      look.size = restyle.size;
    }
    if (restyle.color !== undefined) look.color = parseColor(restyle.color);

    // The check leaves room for the soft edges of the letters at whichever size is the larger.
    const margin = CHECK_MARGIN_EM * Math.max(emSize(run.segments[0].object), look.size ?? 0);
    return this.change(pageIndex, margin, async () => {
      const { outcome, area } = await applyRunEdit(
        {
          engine: this.engine,
          doc: this.document.doc,
          page: page.handle,
          coverage: this.coverage,
          fonts: this.fonts,
        },
        run,
        text,
        look,
      );
      return { value: outcome, areas: [area] };
    });
  }

  /**
   * Moves one run to another place on its page. `revision` must match the
   * snapshot the run came from, and `by` is measured in PDF points as the
   * reader sees the page. Throws PageDamageError, leaving the document as it
   * was, if the saved page would differ anywhere but where the text was and is.
   */
  async move(pageIndex: number, runId: number, revision: number, by: MoveDistance): Promise<void> {
    const page = this.loadPage(pageIndex);
    const run = page.revision === revision ? this.analyse(page).runs[runId] : undefined;
    if (!run) throw new StalePageError();
    // Checked first: a run that cannot be moved is turned away with the document untouched.
    if (!run.editable || !run.whole) throw new Error('This text cannot be moved on its own');

    const size = this.pageSizes[pageIndex];
    const margin = CHECK_MARGIN_EM * emSize(run.segments[0].object);
    await this.change(pageIndex, margin, async () => {
      const areas = applyRunMove(
        { engine: this.engine, page: page.handle, viewWidth: size.width, viewHeight: size.height },
        run,
        by,
      );
      return { value: undefined, areas };
    });
  }

  /**
   * Adds a line of new text on top of a page. `at` is where its baseline
   * starts, in PDF points from the top-left corner of the page as shown.
   * Throws PageDamageError, leaving the document as it was, if the saved page
   * would differ anywhere other than the new text.
   */
  async addText(pageIndex: number, at: TextPosition, text: string, style: TextStyle): Promise<void> {
    const page = this.loadPage(pageIndex);
    const knownDamage = this.damagedByEditing.get(pageIndex);
    if (knownDamage !== undefined) throw new PageDamageError(knownDamage);
    // Done first: text that cannot be drawn is turned away with the document untouched.
    const prepared = await prepareText(this.fonts, text, style);

    const size = this.pageSizes[pageIndex];
    await this.change(pageIndex, CHECK_MARGIN_EM * prepared.size, async () => {
      const area = placeText(
        {
          engine: this.engine,
          doc: this.document.doc,
          page: page.handle,
          viewWidth: size.width,
          viewHeight: size.height,
        },
        prepared,
        at,
      );
      return { value: undefined, areas: [area] };
    });
  }

  /**
   * Puts a picture on top of a page, filling `rect`, which is measured in PDF
   * points from the top-left corner of the page as shown. Throws
   * PageDamageError, leaving the document as it was, if the saved page would
   * differ anywhere other than under the picture.
   */
  async addImage(pageIndex: number, source: ImageSource, rect: ViewRect): Promise<void> {
    const page = this.loadPage(pageIndex);
    await this.change(pageIndex, ITEM_CHECK_MARGIN, async () => ({
      value: undefined,
      areas: [placeImage(this.itemContext(pageIndex, page), source, rect)],
    }));
  }

  /**
   * Puts a shape on top of a page, filling `rect`, which is measured in PDF
   * points from the top-left corner of the page as shown. `color` is written
   * as #rrggbb. Throws PageDamageError, leaving the document as it was, if
   * the saved page would differ anywhere other than under the shape.
   */
  async addShape(pageIndex: number, kind: ShapeKind, color: string, rect: ViewRect): Promise<void> {
    const page = this.loadPage(pageIndex);
    await this.change(pageIndex, ITEM_CHECK_MARGIN, async () => ({
      value: undefined,
      areas: [placeShape(this.itemContext(pageIndex, page), kind, color, rect)],
    }));
  }

  /**
   * Draws on top of a page with a pen `width` points thick. `points` are x
   * and y in turn, in PDF points from the top-left corner of the page as
   * shown: every point of a freehand line, the two ends of a line or an
   * arrow, or two opposite corners of a box or of the box a circle fills.
   * `color` is written as #rrggbb.
   */
  async addDrawing(pageIndex: number, kind: DrawKind, color: string, width: number, points: readonly number[]): Promise<void> {
    const page = this.loadPage(pageIndex);
    // Worked out first: a drawing that cannot be made is turned away with the document untouched.
    if (!isDrawn(kind)) throw new Error('That is not something the pen draws');
    parseColor(color);
    const path = drawingPath(kind, points, width);
    await this.change(pageIndex, ITEM_CHECK_MARGIN, async () => ({
      value: undefined,
      areas: [placeDrawing(this.itemContext(pageIndex, page), kind, color, width, path)],
    }));
  }

  /**
   * Moves an image, a shape or a drawing the editor added, or changes its
   * size, so that it fills `rect`. `revision` must match the snapshot the
   * item came from.
   */
  async moveItem(pageIndex: number, itemId: number, revision: number, rect: ViewRect): Promise<void> {
    const page = this.loadPage(pageIndex);
    const item = page.revision === revision ? this.itemsOn(pageIndex, page)[itemId] : undefined;
    if (!item) throw new StalePageError();
    const { kind } = item;
    await this.change(pageIndex, ITEM_CHECK_MARGIN, async () => ({
      value: undefined,
      areas: isDrawn(kind)
        ? moveDrawing(this.itemContext(pageIndex, page), { ...item, kind }, rect)
        : moveItem(this.itemContext(pageIndex, page), item, rect),
    }));
  }

  /**
   * Moves the ends of a line or an arrow the editor added. `ends` is x and y
   * of where it is to start, then of where it is to end or point, in PDF
   * points from the top-left corner of the page as shown. `revision` must
   * match the snapshot the item came from.
   */
  async moveItemEnds(pageIndex: number, itemId: number, revision: number, ends: readonly number[]): Promise<void> {
    const page = this.loadPage(pageIndex);
    const item = page.revision === revision ? this.itemsOn(pageIndex, page)[itemId] : undefined;
    if (!item) throw new StalePageError();
    const { kind } = item;
    if (!hasEnds(kind) || !item.drawn) throw new Error('Only a line or an arrow has ends to move');
    // Worked out first: ends too close together are turned away with the document untouched.
    drawingPath(kind, ends, item.drawn.width);
    await this.change(pageIndex, ITEM_CHECK_MARGIN, async () => ({
      value: undefined,
      areas: moveEnds(this.itemContext(pageIndex, page), { ...item, kind }, ends),
    }));
  }

  /**
   * Gives something drawn another colour, another thickness of pen, or both.
   * `color` is written as #rrggbb and `width` is in PDF points; whichever is
   * left out stays as it is. `revision` must match the snapshot the item came from.
   */
  async restyleItem(
    pageIndex: number,
    itemId: number,
    revision: number,
    look: { color?: string; width?: number },
  ): Promise<void> {
    const page = this.loadPage(pageIndex);
    const item = page.revision === revision ? this.itemsOn(pageIndex, page)[itemId] : undefined;
    if (!item) throw new StalePageError();
    const { kind, drawn } = item;
    if (!isDrawn(kind) || !drawn) throw new Error('Only something drawn has a colour and a pen to change');
    const color = look.color ?? drawn.color;
    const width = look.width ?? drawn.width;
    // Worked out first: a look that cannot be given is turned away with the document untouched.
    parseColor(color);
    const context = this.itemContext(pageIndex, page);
    checkRect(context, kind, inkRect(pathWithPen({ ...item, kind }, width), width));
    // Asked to look as it does already, it is left alone, and undo has no step to take back.
    if (color === drawn.color && width === drawn.width) return;
    await this.change(pageIndex, ITEM_CHECK_MARGIN, async () => ({
      value: undefined,
      areas: restyleDrawing(context, { ...item, kind }, { color, width }),
    }));
  }

  /**
   * Rubs out what was drawn on a page where a rubber went. `rubber` is x and
   * y in turn, the points its middle passed through, in PDF points from the
   * top-left corner of the page as shown, and `radius` is how far it reaches
   * from them. A freehand line loses the part that was rubbed; a line, an
   * arrow, a box or a circle that is touched goes whole. Text, images and the
   * other shapes are left alone. Returns how many drawings were touched: when
   * none was, the document is not changed and undo has no step to take back.
   */
  async erase(pageIndex: number, rubber: readonly number[], radius: number): Promise<number> {
    const page = this.loadPage(pageIndex);
    if (!Number.isFinite(radius) || radius <= 0 || radius > MAX_RUBBER_RADIUS) {
      throw new Error('A rubber has to have a size');
    }
    if (rubber.length > MAX_RUBBER_POINTS * 2) throw new Error('That is too much to rub out in one go');
    // Worked out first: where there is nothing to rub out, nothing is changed.
    const rubbed = rubbedBy(this.itemsOn(pageIndex, page), rubber, radius);
    if (rubbed.length === 0) return 0;
    await this.change(pageIndex, ITEM_CHECK_MARGIN, async () => ({
      value: undefined,
      areas: eraseDrawings(this.itemContext(pageIndex, page), rubbed),
    }));
    return rubbed.length;
  }

  /**
   * Takes an image or a shape the editor added off its page, and an image's
   * data out of the document. `revision` must match the snapshot the item came from.
   */
  async removeItem(pageIndex: number, itemId: number, revision: number): Promise<void> {
    const page = this.loadPage(pageIndex);
    const item = page.revision === revision ? this.itemsOn(pageIndex, page)[itemId] : undefined;
    if (!item) throw new StalePageError();
    await this.change(
      pageIndex,
      ITEM_CHECK_MARGIN,
      async () => ({ value: undefined, areas: [removeItem(this.itemContext(pageIndex, page), item)] }),
      // A shape is a few numbers in the page itself. Only an image has data of its own to leave behind.
      { leavesDataBehind: item.kind === 'image' },
    );
  }

  /**
   * Makes one change to a page as a single step that undo can take back.
   * `apply` alters the page and reports the areas it redrew. The page is then
   * saved, read back and compared with how it looked before: if anything
   * further than `margin` from those areas came out different, the change is
   * abandoned, the document is put back and PageDamageError is thrown.
   */
  private async change<T>(
    pageIndex: number,
    margin: number,
    apply: () => Promise<{ value: T; areas: Bounds[] }>,
    options: { leavesDataBehind?: boolean } = {},
  ): Promise<T> {
    const page = this.loadPage(pageIndex);
    const knownDamage = this.damagedByEditing.get(pageIndex);
    if (knownDamage !== undefined) throw new PageDamageError(knownDamage);

    const before: HistoryStep = {
      bytes: this.save(),
      stateId: this.stateId,
      pageIndex,
    };
    const checkSize = this.checkSize(pageIndex);
    const reference = renderPage(this.engine, page.handle, checkSize.width, checkSize.height);
    try {
      const { value, areas } = await apply();
      if (!this.engine.FPDFPage_GenerateContent(page.handle)) {
        throw new Error('The page could not be rewritten');
      }
      const saved = saveDocument(this.engine, this.document.doc);
      const changedPixels = this.countCollateralChanges(saved, pageIndex, reference, areas, margin);
      if (changedPixels > 0) throw new PageDamageError(changedPixels);
      page.revision = this.nextRevision++;
      page.analysis = undefined;
      page.items = undefined;
      this.currentBytes = options.leavesDataBehind ? this.shedUnusedData(saved, pageIndex) : saved;
      this.stateId = ++this.lastStateId;
      this.past.push(before);
      this.future.length = 0;
      this.trimHistory();
      return value;
    } catch (error) {
      // An unsupported-characters failure happens before anything is changed.
      // Any other failure may have left the page half-changed, so the document
      // is put back exactly as it was before the attempt.
      if (!(error instanceof UnsupportedCharactersError)) {
        // Rewriting this page damages it whatever the change, so all of it is locked.
        if (error instanceof PageDamageError) this.damagedByEditing.set(pageIndex, error.changedPixels);
        try {
          this.restore(before);
        } catch {
          // Going back failed too. The page is at least read afresh, and the
          // original failure below is the one worth reporting.
          page.revision = this.nextRevision++;
          page.analysis = undefined;
          page.items = undefined;
          this.currentBytes = undefined;
          this.stateId = ++this.lastStateId;
        }
      }
      throw error;
    }
  }

  /**
   * Drops data that nothing in the document uses any longer. Something taken
   * off a page stays inside the document it was added to, where it could be
   * dug out of the downloaded file. A document read afresh is saved without
   * such leftovers, so the session carries on with one read from `saved`.
   * Returns the document's bytes from then on.
   */
  private shedUnusedData(saved: Uint8Array, pageIndex: number): Uint8Array {
    const { engine } = this;
    const next = openDocument(engine, saved);
    this.closeDocument();
    this.document = next;
    this.fonts = new EmbeddedFonts(engine, next.doc, this.fontFiles);

    const tidy = saveDocument(engine, next.doc);
    // The tidy copy is only kept if the page looks exactly as it did.
    const { width, height } = this.checkSize(pageIndex);
    const reference = renderPage(engine, this.loadPage(pageIndex).handle, width, height);
    return this.countCollateralChanges(tidy, pageIndex, reference, [], 0) === 0 ? tidy : saved;
  }

  /** Takes back the latest edit. Returns the page that changed, or undefined if there is nothing to undo. */
  undo(): number | undefined {
    return this.step(this.past, this.future);
  }

  /** Reapplies the edit most recently undone. Returns the page that changed, or undefined if there is none. */
  redo(): number | undefined {
    return this.step(this.future, this.past);
  }

  private step(from: HistoryStep[], to: HistoryStep[]): number | undefined {
    const target = from[from.length - 1];
    if (!target) return undefined;
    const here: HistoryStep = { bytes: this.save(), stateId: this.stateId, pageIndex: target.pageIndex };
    this.restore(target);
    from.pop();
    to.push(here);
    return target.pageIndex;
  }

  /** Replaces the open document with an earlier or later state of itself. */
  private restore(step: HistoryStep): void {
    // Opened first, so that a failure leaves the current document in place.
    const next = openDocument(this.engine, step.bytes);
    this.closeDocument();
    this.document = next;
    this.fonts = new EmbeddedFonts(this.engine, next.doc, this.fontFiles);
    this.currentBytes = step.bytes;
    this.stateId = step.stateId;
  }

  /** Drops the oldest undo steps once the history holds more than its allowance. */
  private trimHistory(): void {
    let total = 0;
    for (const step of this.past) total += step.bytes.length;
    // The latest step is always kept, however large, so one undo is always possible.
    while (total > this.historyBytes && this.past.length > 1) {
      total -= this.past[0].bytes.length;
      this.past.shift();
    }
  }

  /** Returns the current document as PDF bytes. The caller must not change them. */
  save(): Uint8Array {
    // An unedited document is returned as the very bytes that were opened.
    this.currentBytes ??= saveDocument(this.engine, this.document.doc);
    return this.currentBytes;
  }

  private closeDocument(): void {
    for (const page of this.pages.values()) this.engine.FPDF_ClosePage(page.handle);
    this.pages.clear();
    this.fonts.dispose();
    this.document.close();
  }

  close(): void {
    this.closeDocument();
    this.past.length = 0;
    this.future.length = 0;
    this.currentBytes = undefined;
  }
}
