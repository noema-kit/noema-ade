// A Settings page that keeps a list the person adds to, as the agents named
// there and the MCP servers: a row for each, and one form that takes a new
// one or changes one kept.

import { $, button, el, hold } from "../shared/dom";

/**
 * What makes a page of `Item`s. Its elements are `ONEs-table`, `ONEs-none`,
 * `ONE-new`, `ONE-form`, `ONE-form-title`, `ONE-save`, `ONE-cancel`, and a
 * field `ONE-PART` for each of `parts`.
 */
interface Listed<Item> {
  one: string;
  /** What the form takes of an item. */
  parts: (keyof Item & string)[];
  /** A new item before anything is typed, and what its form is headed. */
  blank: Item;
  fresh: string;
  /** Keeps these in place of those before. True when the core did; a refusal is shown by the page. */
  keep: (items: Item[]) => Promise<boolean>;
  icon: (name: "edit" | "trash") => SVGElement;
  /** A row's sign and the note under its name, whether it is out of use, and its tools before Edit. `change` keeps another in the item's place. */
  row: (item: Item, change: (now: Item) => unknown) => { sign: Node; note: string; out?: boolean; tools?: HTMLElement[] };
}

/** Wires the page up, and answers what draws it with the items the core keeps. */
export function listed<Item extends { name: string }>({ one, parts, blank, fresh, keep, icon, row }: Listed<Item>) {
  let items: Item[] = [];
  /** The item in the form, by its place, or a new one at the end. Null while the form is closed. */
  let editing: number | null = null;
  const field = (part: string) => $(`${one}-${part}`) as unknown as HTMLInputElement;

  function draw(now: Item[]) {
    items = now;
    if (editing !== null && editing > items.length) editing = null;
    const rows = items.map((item, at) => {
      const remove = () => {
        // The form keeps to the item it holds, which may move up a place, or closes with the one deleted.
        if (editing === at) editing = null;
        else if (editing !== null && editing > at) editing -= 1;
        return keep(items.filter((_, other) => other !== at));
      };
      const { sign, note, out, tools = [] } = row(item, (changed) => keep(items.map((other, place) => (place === at ? changed : other))));
      const actions = el("span", { className: "actions" }, ...tools, button("icon", icon("edit"), "Edit", () => edit(at)), button("icon delete", icon("trash"), "Delete", remove));
      const head = el("h4", {}, el("span", { className: "kind" }, sign), item.name);
      return el("li", { className: `field host${out ? " out" : ""}` }, el("div", {}, head, el("p", { className: "note", textContent: note })), actions);
    });
    hold($(`${one}s-table`), ...rows);
    $(`${one}s-none`).hidden = rows.length > 0;
    $(`${one}-form`).hidden = editing === null;
    $(`${one}-form-title`).textContent = editing === null || editing === items.length ? fresh : `Edit ${items[editing].name}`;
  }

  function edit(at: number) {
    editing = at;
    for (const part of parts) field(part).value = String((items[at] ?? blank)[part]);
    draw(items);
    field(parts[0]).focus();
  }

  async function save() {
    if (editing === null) return;
    const item = { ...(items[editing] ?? blank), ...Object.fromEntries(parts.map((part) => [part, field(part).value])) };
    const all = editing < items.length ? items.map((other, at) => (at === editing ? item : other)) : [...items, item];
    if (await keep(all)) stop();
  }

  function stop() {
    editing = null;
    draw(items);
  }

  $(`${one}-new`).addEventListener("click", () => edit(items.length));
  $(`${one}-save`).addEventListener("click", save);
  $(`${one}-cancel`).addEventListener("click", stop);
  for (const part of parts) field(part).addEventListener("keydown", (event) => event.key === "Enter" && (event.preventDefault(), save()));
  return draw;
}
