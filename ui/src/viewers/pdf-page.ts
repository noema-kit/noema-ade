// One page of a PDF, as a note shows it. It is drawn as it comes near the
// view and let go of far from it, as each page takes megabytes.

import { el } from "../shared/dom";
import { open, type PdfFile } from "./pdf-file";

const NEAR = "600px"; // How far out of view a page is drawn.
const KEPT = 10_000; // Milliseconds a PDF stays open once a page of it is drawn, for the next one.
const SOFT = 1.1; // How far a drawn page may be stretched before it is drawn again.

/** The PDFs open for their pages, by address, each closed a while after its last. */
const files = new Map<string, PdfFile & { timer?: number }>();
let last: Promise<unknown> = Promise.resolve(); // Pages are drawn one at a time.

/** Draws page `number` of the PDF at `address`, `width` of the screen's pixels wide. */
async function draw(address: string, size: number, number: number, width: number) {
  let file = files.get(address);
  if (!file) {
    const locked = Promise.withResolvers<never>();
    const { pdf, close } = open(address, size, () => locked.reject(new Error("This PDF is locked.")));
    file = { pdf: Promise.race([pdf, locked.promise]), close };
    files.set(address, file);
  }
  clearTimeout(file.timer);
  try {
    const pdf = await file.pdf;
    const page = await pdf.getPage(Math.min(number, pdf.numPages));
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    const canvas = el("canvas", { width: Math.round(viewport.width), height: Math.round(viewport.height) });
    await page.render({ canvas, viewport }).promise;
    page.cleanup();
    return canvas;
  } finally {
    const { close } = file;
    file.timer = window.setTimeout(() => (files.delete(address), close()), KEPT);
  }
}

/** Page `number` of the PDF at `address`, as wide as its place. `failed` is told where it cannot be drawn. */
export function pdfPage(address: string, size: number, number: number, failed: (why: string) => void) {
  const sheet = el("div", { className: "pdf-page" });
  let near = false;
  let drawn = 0; // How wide it is drawn, in the screen's pixels.
  let busy = false;

  /** Draws it where it is near the view and not drawn as large as it shows. */
  async function look() {
    const wide = () => Math.round(sheet.clientWidth * devicePixelRatio);
    if (busy || !near || wide() <= drawn * SOFT) return;
    busy = true;
    const turn = last.then(async () => {
      const width = wide();
      const canvas = near && width ? await draw(address, size, number, width) : null;
      if (!canvas) return;
      sheet.style.aspectRatio = `${canvas.width} / ${canvas.height}`;
      sheet.replaceChildren(canvas);
      drawn = width;
    });
    last = turn.catch(() => {});
    try {
      await turn;
    } catch (why) {
      return failed((why as Error).message);
    }
    busy = false;
    look();
  }

  new IntersectionObserver((entries) => {
    const { isIntersecting, boundingClientRect } = entries.at(-1)!;
    near = isIntersecting;
    if (near) look();
    // In a tab out of sight it stays drawn, to show at once when the tab does.
    else if (boundingClientRect.width || !sheet.isConnected) (sheet.replaceChildren(), (drawn = 0));
  }, { rootMargin: NEAR, scrollMargin: NEAR }).observe(sheet);
  new ResizeObserver(look).observe(sheet);
  return sheet;
}
