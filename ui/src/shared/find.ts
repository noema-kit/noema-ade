// The bar that finds text in what is in front, as in Terminal and Preview: it
// finds as one types; ⏎ and ⌘G go to the next match, with ⇧ to the one
// before, and ⎋ closes it.

import { icon } from "../app/icons";
import { button, el } from "./dom";
import { mac } from "./keys";

/** What a find bar is over. */
interface Over {
  /** What it finds in, as its field is named. */
  label: string;
  /** Goes to the next match, `by` 1, or the one before, -1. `typed` says the text has just changed, or that there is none now. */
  seek(by: 1 | -1, typed: boolean): void;
  /** Lets go of the matches, and takes the keys back. */
  closed(): void;
}

/** A find bar, hidden until it is opened. */
export function findBar({ label, seek, closed }: Over) {
  const input = el("input", { type: "text", placeholder: "Find", spellcheck: false, autocomplete: "off" });
  input.setAttribute("aria-label", label);
  const count = el("span", { className: "count" });
  const close = () => {
    node.hidden = true;
    closed();
  };
  const node = el(
    "div",
    { className: "find", hidden: true },
    input,
    count,
    button("", icon("previous"), "Previous match (⇧⏎)", () => seek(-1, false)),
    button("", icon("fold"), "Next match (⏎)", () => seek(1, false)),
    button("", icon("close"), "Close (⎋)", close),
  );
  // While an input method composes, its keys and text are its own until it is done.
  input.addEventListener("input", (event) => !event.isComposing && seek(1, true));
  input.addEventListener("compositionend", () => seek(1, true));
  input.addEventListener("keydown", (event) => {
    const again = event.key === "Enter" || (event.code === "KeyG" && (mac ? event.metaKey : event.ctrlKey));
    if (event.isComposing || (event.key !== "Escape" && !again)) return;
    event.preventDefault();
    event.stopPropagation();
    if (again) seek(event.shiftKey ? -1 : 1, false);
    else close();
  });
  return {
    node,
    input,
    count,
    /** Takes the keys, with what was looked for last ready to type over, and looks for that again. */
    open() {
      node.hidden = false;
      input.focus();
      input.select();
      if (input.value) seek(1, true);
    },
    /** Says which match is on, of how many. */
    tell(at: number, of: number) {
      count.textContent = !input.value ? "" : of ? `${at}/${of}` : "No results";
      node.classList.toggle("missing", Boolean(input.value) && !of);
    },
  };
}
export type FindBar = ReturnType<typeof findBar>;

/** Whether to tell capitals from small letters, which a text with a capital in it asks for. */
export const cased = (text: string) => /\p{Lu}/u.test(text);
