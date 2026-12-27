// A file's sign, by its name: Catppuccin's drawings for VS Code, which
// `scripts/file-icons.mjs` keeps in `ui/file-icons`, in the theme's tints.

import set from "../../file-icons/icons.json?raw";
import { svg } from "./dom";
import { nameOf } from "./path";

const icons = new Map(Object.entries((JSON.parse(set) as { icons: Record<string, { draw: string; names: string[]; endings: string[] }> }).icons));
const names = new Map<string, string>();
const endings = new Map<string, string>();
for (const [kind, icon] of icons) {
  for (const name of icon.names) names.set(name, kind);
  for (const ending of icon.endings) endings.set(ending, kind);
}
const drawn = new Map<string, SVGElement>();

/** The icon a file takes: its whole name's, else its longest ending's, as `d.ts` before `ts`, else a plain file's. */
export function fileKind(path: string) {
  const name = nameOf(path).toLowerCase();
  let kind = names.get(name);
  for (let dot = name.indexOf("."); !kind && dot >= 0; dot = name.indexOf(".", dot + 1)) kind = endings.get(name.slice(dot + 1));
  return kind ?? "_file";
}

/** A file's sign, which says which icon it is as `data-file`. */
export function fileIcon(path: string) {
  const kind = fileKind(path);
  let sign = drawn.get(kind);
  if (!sign) {
    sign = svg("svg", { class: "file-icon", viewBox: "0 0 16 16", "data-file": kind });
    sign.innerHTML = icons.get(kind)!.draw;
    drawn.set(kind, sign);
  }
  return sign.cloneNode(true) as SVGElement;
}
