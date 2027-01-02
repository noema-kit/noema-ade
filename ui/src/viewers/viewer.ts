// What shows a file that reads as neither text nor a note: a PDF, a picture,
// a player or a table. Each is made for one version of its file, and the tab
// that holds it makes another once the file changes.

import { menu, menuItem } from "../shared/menu";

/** A file to show, and what its viewer asks of the page. */
export interface Source {
  /** Where the file is now, which a rename changes. */
  path(): string;
  /** Where the page loads it. */
  address: string;
  size: number;
  /** A PDF's page or a table's line to open it at. */
  at?: number;
  /** The line that was at the top of the table it replaces. */
  was?: number;
  /** Opens a web address in the browser. */
  web(address: string): void;
  /** Copies `text`, and says so. */
  copy(text: string): void;
}

/** A file shown in a tab. */
export interface Viewer {
  node: HTMLElement;
  /** Done once what is shown can be moved about in; fails with why the file cannot be shown. */
  ready: Promise<unknown>;
  /** Done once what is in view is drawn, where that takes longer. */
  drawn?: Promise<unknown>;
  /** Its own controls, for the tab's corner. */
  tools?: HTMLElement;
  /** Its own choices, for the tab's More. */
  choices?(): (HTMLElement | null)[];
  /** Goes to a PDF's page or a table's line. */
  goTo?(at: number): void;
  /** The line of its file at a table's top. */
  line?(): number;
  /** Opens its find bar. */
  find?(): void;
  /** Takes the keys, where they do something in it. */
  focus?(): void;
  close(): void;
}

/** A heading of a note or a PDF. */
export interface Heading {
  text: string;
  level: number;
  go(): void;
}

/** Where a film at `address` is loaded from to show its first frame, which WebKit draws only for one that begins past its start. */
export const filmAt = (address: string) => `${address}#t=0.001`;

/** Lists headings under `anchor`, each a click from its place. */
export function outlineMenu(anchor: HTMLElement, headings: Heading[]) {
  menu(anchor, headings.map(({ text, level, go }) => {
    const item = menuItem(text, go, { title: text });
    item.style.paddingLeft = `${8 + (level - 1) * 12}px`;
    return item;
  }));
}
