// Files of the kinds ADE shows without an editor, made here byte by byte, as
// no tool that writes them is on every machine: a PDF, one locked with a
// password, a sound, a table and a drawing, and a note that shows them.

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

const md5 = (...parts) => createHash("md5").update(Buffer.concat(parts)).digest();

/** RC4, which locked the first PDFs. */
function rc4(key, data) {
  const box = Array.from({ length: 256 }, (_, at) => at);
  const swap = (a, b) => ([box[a], box[b]] = [box[b], box[a]]);
  for (let i = 0, j = 0; i < 256; i++) swap(i, (j = (j + box[i] + key[i % key.length]) & 255));
  let [i, j] = [0, 0];
  return Buffer.from(data.map((byte) => {
    swap((i = (i + 1) & 255), (j = (j + box[i]) & 255));
    return byte ^ box[(box[i] + box[j]) & 255];
  }));
}

/** The bytes a PDF fills a password up to 32 with. */
const FILL = Buffer.from("28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A", "hex");

/** What locks a PDF whose name is `id` with `password`: its entry in the file, and how an object's bytes are written. */
function lock(password, id) {
  const filled = Buffer.concat([Buffer.from(password), FILL]).subarray(0, 32);
  const owner = rc4(md5(filled).subarray(0, 5), filled);
  const key = md5(filled, owner, Buffer.from([252, 255, 255, 255]), id).subarray(0, 5);
  return {
    entry: `<< /Filter /Standard /V 1 /R 2 /P -4 /O <${owner.toString("hex")}> /U <${rc4(key, FILL).toString("hex")}> >>`,
    write: (number, bytes) => rc4(md5(key, Buffer.from([number, number >> 8, 0, 0, 0])).subarray(0, 10), bytes),
  };
}

/**
 * A PDF of pages of 300 by 400 points, each of the lines given for it. Its
 * outline is `headings`, each a title, its page and the headings under it, and
 * page 1 links to the last page and to example.com, one under the other.
 */
export function pdf(pages, headings = [], password = null) {
  const objects = []; // Each object's text, and the bytes of its stream if it has one.
  const add = (text, bytes) => objects.push({ text, bytes });
  const FIRST = 4; // The first page's number: a page and what it draws come in turns.
  const pageAt = (page) => FIRST + (page - 1) * 2;
  const outline = pageAt(pages.length + 1); // The outline's number, before its headings'.
  add(`<< /Type /Catalog /Pages 2 0 R ${headings.length ? `/Outlines ${outline} 0 R` : ""} >>`);
  add(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, at) => `${pageAt(at + 1)} 0 R`).join(" ")}] /MediaBox [0 0 300 400] /Resources << /Font << /F 3 0 R >> >> >>`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const link = (top, to) => `<< /Type /Annot /Subtype /Link /Rect [30 ${top - 16} 200 ${top}] /Border [0 0 0] ${to} >>`;
  for (const [at, lines] of pages.entries()) {
    const links = at === 0 ? `/Annots [${link(300, `/Dest [${pageAt(pages.length)} 0 R /XYZ 0 400 null]`)} ${link(280, "/A << /S /URI /URI (https://example.com/) >>")}]` : "";
    add(`<< /Type /Page /Parent 2 0 R /Contents ${objects.length + 2} 0 R ${links} >>`);
    add("", Buffer.from(`BT /F 14 Tf 18 TL 30 350 Td ${lines.map((line) => `(${line}) Tj T*`).join(" ")} ET`));
  }
  if (headings.length) {
    const under = (list) => list.reduce((count, [, , inner = []]) => count + 1 + under(inner), 0);
    /** Adds the headings of `list`, each before those under it, numbered from `from` on. */
    const place = (list, parent, from) => {
      const numbers = list.map((_, at) => from + under(list.slice(0, at)));
      for (const [at, [title, page, inner = []]] of list.entries()) {
        const next = [at ? `/Prev ${numbers[at - 1]} 0 R` : "", at < list.length - 1 ? `/Next ${numbers[at + 1]} 0 R` : ""].join(" ");
        const first = numbers[at] + 1;
        add(`<< /Title (${title}) /Parent ${parent} 0 R /Dest [${pageAt(page)} 0 R /XYZ 0 370 null] ${next} ${inner.length ? `/First ${first} 0 R /Last ${first + under(inner.slice(0, -1))} 0 R /Count ${under(inner)}` : ""} >>`);
        place(inner, numbers[at], first);
      }
    };
    add(`<< /Type /Outlines /First ${outline + 1} 0 R /Last ${outline + 1 + under(headings.slice(0, -1))} 0 R /Count ${under(headings)} >>`);
    place(headings, outline, outline + 1);
  }
  const id = Buffer.from("made for the test");
  const locked = password === null ? null : lock(password, id);

  let file = Buffer.from("%PDF-1.4\n");
  const starts = objects.map(({ text, bytes }, at) => {
    const start = file.length;
    const stream = bytes && (locked ? locked.write(at + 1, bytes) : bytes);
    file = Buffer.concat([file, Buffer.from(`${at + 1} 0 obj\n${stream ? `<< /Length ${stream.length} >>\nstream\n` : text}`), stream ?? Buffer.of(), Buffer.from(`${stream ? "\nendstream" : ""}\nendobj\n`)]);
    return start;
  });
  const table = starts.map((start) => `${String(start).padStart(10, "0")} 00000 n \n`).join("");
  const about = `/Size ${objects.length + 1} /Root 1 0 R /ID [<${id.toString("hex")}> <${id.toString("hex")}>] ${locked ? `/Encrypt ${locked.entry}` : ""}`;
  return Buffer.concat([file, Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<< ${about} >>\nstartxref\n${file.length}\n%%EOF\n`)]);
}

/** A second of a plain tone, as a WAV of one byte a sample. */
export function tone() {
  const rate = 8000;
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + rate, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write("data", 36);
  head.writeUInt32LE(rate, 40);
  return Buffer.concat([head, Buffer.from(Array.from({ length: rate }, (_, at) => 128 + Math.round(60 * Math.sin((at * 440 * 2 * Math.PI) / rate))))]);
}

/** Fills `folder` with a file of each kind, and `note.md`, which shows and links to them. */
export function shelf(folder) {
  mkdirSync(folder, { recursive: true });
  const put = (name, data) => writeFileSync(join(folder, name), data);
  const page = (number) => [`Page ${number} of the paper`, "", number === 1 ? "To the last page" : `The plan of step ${number}`, "", "A line that is bro-", "ken over two lines."];
  put("paper.pdf", pdf(Array.from({ length: 12 }, (_, at) => page(at + 1)), [["Opening", 1], ["Middle", 5, [["A closer look", 6], ["An aside", 7]]], ["Ending", 12]]));
  put("locked.pdf", pdf([["Kept from others"]], [], "open sesame"));
  put("broken.pdf", "%PDF-1.4\nnothing more\n");
  put("tone.wav", tone());
  // Quoted commas, quotes and line breaks, a short row, a value too long for its column, and enough rows that most are out of sight.
  const items = Array.from({ length: 2000 }, (_, at) => `Item ${at + 1},${1900 + (at % 120)},${at * 3}\n`).join("");
  put("table.csv", `name,year,cost\n"Lamp, brass",1931,12.5\n"The ""good"" chair",1954,\nTwo\n"In two\nlines",2001,-3\n${"A long tale. ".repeat(30)}The end.,2002,1\n${items}`);
  put("drawing.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="1500" viewBox="0 0 40 20"><rect width="40" height="20" fill="#7c8f8a"/></svg>\n');
  // A long note, whose pages are out of reach from either end.
  const lines = (count) => Array.from({ length: count }, (_, at) => `A line to read, ${at + 1}.\n`).join("\n");
  put("long.md", `# Long\n\n${lines(40)}\n${[3, 4, 5, 6].map((number) => `![[paper.pdf#page=${number}]]\n\n${lines(12)}`).join("\n")}\n${lines(40)}`);
  // A note that shows two sections of another, one of which shows the first note in turn. Under its own last heading is enough for that to come to the top.
  put("part.md", "---\nkind: part\n---\n\n# Part\n\nWhat comes first.\n\n## Wanted\n\nThe wanted words, with a note.[^1]\n\n### Under it\n\nWhat lies under.\n\n## After\n\nWhat comes after.\n\n![[note]]\n\n[^1]: The note itself.\n");
  put("note.md", `# The note

To [[paper.pdf#page=8|page 8]], [the last page](paper.pdf#page=12), [[part#Wanted|a section]] and [another](part.md#after).

![[drawing.svg|80]]

![[paper.pdf#page=2]]

![A tone](tone.wav)

![[part#Wanted]]

![[part#After]]

![[locked.pdf]] ![[table.csv]] ![[gone]]

## Wanted

The note's own.
${Array.from({ length: 40 }, (_, at) => `\nLine ${at + 1} of it.\n`).join("")}`);
}

/** A picture `width` by `height` in full colour, as a PNG: bands of colour with a grain, so it packs about as well as a screenshot. */
function png(width, height) {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0, at = 0; y < height; y++) {
    at++; // Each row begins with how it was filtered: not at all.
    for (let x = 0; x < width; x++) {
      rows[at++] = (x >> 4) ^ (y >> 5);
      rows[at++] = (y >> 4) + ((x * y) & 7);
      rows[at++] = (x + y) >> 5;
    }
  }
  const chunk = (kind, data) => {
    const body = Buffer.concat([Buffer.from(kind), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2], 8); // Eight bits a colour, and three colours.
  return Buffer.concat([Buffer.from("89504E470D0A1A0A", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(rows, { level: 1 })), chunk("IEND", Buffer.of())]);
}

/** Fills `folder` with a large file of each kind that is sized and moved about in: a photograph's pixels, a drawing of thousands of shapes and a book. */
export function heavy(folder) {
  mkdirSync(folder, { recursive: true });
  const put = (name, data) => writeFileSync(join(folder, name), data);
  put("photo.png", png(4000, 3000));
  const shapes = Array.from({ length: 4000 }, (_, at) => {
    const [x, y] = [(at % 80) * 30, Math.floor(at / 80) * 30];
    return `<g transform="translate(${x} ${y})"><rect width="24" height="18" rx="4" fill="#${((at * 2654435) % 0xffffff).toString(16).padStart(6, "0")}" stroke="#345"/><path d="M2 9C8 0 16 18 22 9" fill="none" stroke="#fff"/><text x="3" y="26" font-size="6">n${at}</text></g>`;
  });
  put("plan.svg", `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1500" viewBox="0 0 2400 1500">${shapes.join("")}</svg>\n`);
  const line = (page, at) => `${page}.${at} The journal replays each record once per mount, so`;
  put("book.pdf", pdf(Array.from({ length: 300 }, (_, page) => Array.from({ length: 19 }, (_, at) => line(page + 1, at + 1)))));
}
