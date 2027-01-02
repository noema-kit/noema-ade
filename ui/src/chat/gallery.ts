// A chat's pictures over the whole window, sidebar too, one at a time: each is
// sized and dragged about, and the arrows turn to those it was shown with.

import { button, el } from "../shared/dom";
import { pictureBox } from "../viewers/picture";

/** A picture to show: what it is of, where that is known, and how it is read, as an address, or null where it cannot be. */
export interface Shown {
  name?: string;
  read(): Promise<string | null>;
}

/** Shows `pictures` from the one `at`, until its button, Escape or a click beside the picture puts them away. */
export function gallery(pictures: Shown[], at: number, icon: (name: string) => SVGElement) {
  const had = document.activeElement as HTMLElement | null;
  let close = () => {}; // Lets go of the picture that shows.
  const away = (): void => (close(), shown.remove(), had?.focus({ preventScroll: true }));
  const name = el("span", { className: "name" });
  const count = el("span", { className: "count" });
  const before = button("", icon("back"), "Previous", () => turn(at - 1));
  const after = button("", icon("next"), "Next", () => turn(at + 1));
  const head = el("header", {}, button("", icon("close"), "Close", away));
  const stage = el("div", { className: "stage" });
  const pager = el("div", { className: "pager", hidden: pictures.length < 2 }, before, count, after);
  // It takes the keys itself when a button that had them no longer can.
  const shown: HTMLElement = el("div", { className: "enlarged", tabIndex: -1 }, head, stage, el("footer", {}, name, pager));
  shown.setAttribute("role", "dialog");
  shown.setAttribute("aria-modal", "true");
  shown.setAttribute("aria-label", "Pictures");

  async function turn(to: number) {
    if (!pictures[to]) return;
    at = to;
    name.textContent = pictures[to].name ?? "";
    count.textContent = `${to + 1} of ${pictures.length}`;
    before.disabled = to === 0;
    after.disabled = to === pictures.length - 1;
    shown.focus({ preventScroll: true });
    const src = await pictures[to].read();
    if (at !== to || !shown.isConnected) return; // Turned on, or put away, while it was read.
    close();
    const unread = () => stage.replaceChildren(el("p", { textContent: "This picture cannot be shown." }));
    if (src) {
      const box = pictureBox(el("img", { src, alt: pictures[to].name ?? "Picture" }), { edge: 16, aside: away });
      close = box.close;
      stage.replaceChildren(box.node);
      box.ready.catch(() => box.node.isConnected && unread());
    } else {
      close = () => {};
      unread();
    }
    // The ones beside it are read ahead, so a turn shows them at once.
    for (const beside of [to + 1, to - 1]) pictures[beside]?.read();
  }

  shown.addEventListener("click", ({ target }) => (target === head || target === stage) && away());
  shown.addEventListener("keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Escape") away();
    else if (event.key === "ArrowLeft") turn(at - 1);
    else if (event.key === "ArrowRight") turn(at + 1);
    else if (event.key === "Tab") {
      // The page behind is covered, so the keys stay among the buttons here.
      const buttons = [...shown.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")].filter((each) => each.offsetParent);
      const on = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons.at(event.shiftKey ? Math.max(on, 0) - 1 : (on + 1) % buttons.length)?.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  });
  document.body.append(shown);
  turn(at);
}
