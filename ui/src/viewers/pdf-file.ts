// How a PDF is read, for its tab and for a note that shows a page of it.
//
// PDF.js reads the file in a worker and draws here. Each PDF's worker is its
// own, so one that takes long holds up no other, and closing it frees all it
// took. Only the parts of the file that are needed are read, so a book of
// hundreds of megabytes opens at once.

import { getDocument, InvalidPDFException, PasswordResponses, PDFDataRangeTransport, type PDFDocumentProxy, PDFWorker, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerAddress from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { keep, kept } from "../shared/dom";

const PART = 1 << 18; // The bytes read at once: a page takes a few such parts.
const WHOLE = 32 << 20; // The longest PDF whose rest is read once it shows, so turning its pages waits for nothing.

/** Where PDF.js finds what a PDF may leave out: typefaces, letters' maps, colour profiles and decoders. */
export const data = (name: string) => new URL(`pdfjs/${name}/`, document.baseURI).href;

/** The bytes of a file from `from` to `to`. One answer holds only so many, so the next asks on from where it ended. */
async function read(address: string, from: number, to: number, signal: AbortSignal) {
  const bytes = new Uint8Array(to - from);
  for (let at = from; at < to; ) {
    const answer = await fetch(address, { headers: { Range: `bytes=${at}-${to - 1}` }, signal });
    const part = new Uint8Array(await answer.arrayBuffer());
    if (answer.status !== 206 || !part.length) throw new Error("This file changed while it was read.");
    bytes.set(part, at - from);
    at += part.length;
  }
  return bytes;
}

/** Reads a PDF in the parts PDF.js asks for, which has no way to hear that one cannot be: `failed` does. */
class Parts extends PDFDataRangeTransport {
  readonly #left = new AbortController();
  readonly #address: string;
  readonly #failed: (why: Error) => void;

  constructor(address: string, size: number, failed: (why: Error) => void) {
    super(size, null);
    this.#address = address;
    this.#failed = failed;
  }

  override requestDataRange(from: number, to: number) {
    const { signal } = this.#left;
    read(this.#address, from, to, signal).then((bytes) => this.onDataRange(from, bytes), (why) => signal.aborted || this.#failed(why));
  }

  override abort() {
    this.#left.abort();
  }
}

/** A PDF being read. */
export interface PdfFile {
  /** Fails with why it cannot be read. */
  pdf: Promise<PDFDocumentProxy>;
  /** Lets go of all it took. */
  close(): void;
}

/** Opens the PDF at `address`, of `size` bytes. `locked` is asked for its password, `wrong` where the one it gave was. */
export function open(address: string, size: number, locked: (give: (password: string) => void, wrong: boolean) => void): PdfFile {
  const port = new Worker(workerAddress, { type: "module" });
  const worker = PDFWorker.create({ port, verbosity: VerbosityLevel.ERRORS });
  const failed = Promise.withResolvers<never>();
  const parts = new Parts(address, size, failed.reject);
  const task = getDocument({
    worker,
    range: parts,
    rangeChunkSize: PART,
    disableStream: true,
    enableHWA: true, // Drawn in memory instead, a page is copied to the screen again at each size it is stretched to.
    disableAutoFetch: size > WHOLE,
    verbosity: VerbosityLevel.ERRORS,
    cMapUrl: data("cmaps"),
    standardFontDataUrl: data("standard_fonts"),
    wasmUrl: data("wasm"),
    iccUrl: data("iccs"),
  });
  task.onPassword = (give: (password: string) => void, why: number) => locked(give, why === PasswordResponses.INCORRECT_PASSWORD);
  // A worker that fails to start says nothing to PDF.js, which would wait for it.
  port.addEventListener("error", () => failed.reject(new Error("PDFs cannot be read here.")));
  failed.promise.catch(() => {});
  const opened = task.promise.catch((why: Error) => {
    throw why instanceof InvalidPDFException ? new Error("This PDF is damaged.") : why;
  });
  return {
    pdf: Promise.race([opened, failed.promise]),
    close() {
      parts.abort();
      // One in the middle of a hard page answers late, or never.
      Promise.race([task.destroy(), new Promise((done) => setTimeout(done, 1000))]).catch(() => {}).finally(() => (worker.destroy(), port.terminate()));
    },
  };
}

/** Whether PDFs are drawn in the theme's own colours, in every tab and note alike. */
export const matched = () => kept("pdf-theme") === "on";
const look = () => document.documentElement.classList.toggle("pdf-matched", matched());
export const matchTheme = (on: boolean) => (keep("pdf-theme", on ? "on" : "off"), look());
look();
