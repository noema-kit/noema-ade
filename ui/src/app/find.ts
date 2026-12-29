// Finding text in a pane, in a bar over it, as in Terminal and iTerm2.

import { groundOf, look } from "../settings/theme";
import { cased, findBar } from "../shared/find";
import { channels, HEX } from "../terminal/turn";
import type { TermPane } from "./state";

/** The bar ⌘F opens over a pane. */
export function paneFind(pane: TermPane) {
  const bar = findBar({
    label: "Find in the pane",
    seek: (by, typed) => seekIn(pane, by, typed),
    closed() {
      pane.search.clearDecorations();
      pane.term.focus();
    },
  });
  pane.search.onDidChangeResults(({ resultIndex, resultCount }) => bar.tell(resultIndex + 1, resultCount));
  return bar;
}

/** Goes to the next match, `by` 1, or the one before, -1. As one types, the match under way grows instead. */
function seekIn(pane: TermPane, by: number, incremental: boolean) {
  const text = pane.find.input.value;
  if (!text) {
    pane.search.clearDecorations();
    return pane.find.tell(0, 0);
  }
  const decorations = findColours();
  // The add-on keeps the marks it drew for the same text, in the colours of the last look.
  if (JSON.stringify(decorations) !== pane.findColours) pane.search.clearDecorations();
  pane.findColours = JSON.stringify(decorations);
  const options = { caseSensitive: cased(text), incremental, decorations };
  const found = by < 0 ? pane.search.findPrevious(text, options) : pane.search.findNext(text, options);
  if (!found) pane.find.tell(0, 0);
}

/**
 * Colours for the matches: the theme's accent mixed into the terminal's
 * ground, faint for every match and stronger for the current one, so the
 * text stays readable. xterm.js takes only solid colours here.
 */
function findColours() {
  const ground = groundOf(look);
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  const [from, to] = HEX.test(ground ?? "") && HEX.test(accent) ? [ground!, accent] : ["#000000", "#808080"];
  const [base, tint] = [channels(from), channels(to)];
  const mix = (share: number) => `#${base.map((value, at) => Math.round(value + (tint[at] - value) * share).toString(16).padStart(2, "0")).join("")}`;
  return { matchBackground: mix(0.22), matchOverviewRuler: to, activeMatchBackground: mix(0.45), activeMatchBorder: to, activeMatchColorOverviewRuler: to };
}
