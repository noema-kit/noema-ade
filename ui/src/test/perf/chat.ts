// A chat of 400 turns: reading up through it, scrolling it a screen at a time, typing in it, and a turn's mark turning.

import { before, expect, measure, note, painted, sleep, steady, test } from "../harness";
import { all, crowd, one, openChat, titled } from "../page";

let chat: HTMLElement;
let scroll: HTMLElement;
let column: HTMLElement;
const FRAMES = 300; // How many frames a measure of each one's cost goes through.

before(async () => {
  await crowd();
  chat = (await openChat(titled("Session 0:"))).chat!.node;
  [scroll, column] = [one(".scroll", chat), one(".column", chat)];
  await steady("the chat's rows", () => column.childElementCount);
});

// A turn lasts minutes, and the page moves its marks at every frame of them: the stirring mark, what the agent does
// beside it, and the ring of the task in hand. One that moved a layer would have WebKit work out the page's every layer.
test("a frame of a turn's marks costs the page little", async () => {
  const marks = '<div class="activity"><span class="stir"><i></i><i></i><i></i></span><span class="doing">Working</span></div><div class="todo"><div class="task running"><span class="mark"></span></div></div>';
  column.lastElementChild!.insertAdjacentHTML("beforeend", marks);
  await painted();
  const moving = document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations === Infinity);
  expect(moving.length >= 5, `only ${moving.length} of the marks' animations ran`);
  const began = performance.now();
  for (let frame = 0; frame < FRAMES; frame++) {
    for (const animation of moving) animation.currentTime = Number(animation.currentTime) + 16;
    // The page's own frame asks for the animations too, which has the style resolved.
    document.getAnimations();
  }
  note("µs a frame", ((performance.now() - began) / FRAMES) * 1000, 200);
  for (const mark of all(".activity, .todo", column).slice(-2)) mark.remove();
});

/**
 * Glides up the chat as a trackpad's flick does, 100 px a frame for three
 * screens and then at rest, eight times: the rows above take their height as
 * they come near, and the turns before are read as the top comes near. A row
 * in view may move each frame by as much as the view scrolled and no more; and
 * a view the chat itself moves while it glides is one WebKit stops gliding,
 * but for a glide that reaches the top, which ends there anyway.
 */
test("read up, what is in view stays where the reader's hand put it", async () => {
  let [moved, moves, glided, longest] = [0, 0, 0, 0];
  // What a frame paints is read once its layout and the chat's own anchor have run: in a size watcher made after the chat's, on a mark that changes size at every frame.
  const mark = document.body.appendChild(Object.assign(document.createElement("div"), { style: "position: fixed; left: -10px; width: 1px; height: 1px" }));
  let paint: (() => void) | null = null;
  const watcher = new ResizeObserver(() => paint?.());
  watcher.observe(mark);
  const atPaint = () => new Promise<void>((done) => {
    const late = setTimeout(() => ((paint = null), done()), 200);
    paint = () => ((paint = null), clearTimeout(late), done());
    requestAnimationFrame(() => (mark.style.width = mark.style.width === "1px" ? "2px" : "1px"));
  });
  const inView = () => [...column.querySelectorAll(":scope > .rows:not(.far) > *")].find((row) => row.getBoundingClientRect().top >= scroll.getBoundingClientRect().top);
  /** Scrolls up by `by`, or rests with 0, and sees what the frame painted. */
  const step = async (by: number) => {
    const row = inView();
    const [at, from] = [row?.getBoundingClientRect().top ?? 0, scroll.scrollTop];
    const went = Math.min(by, from);
    const began = performance.now();
    if (went) scroll.scrollTop = from - went;
    await atPaint();
    longest = Math.max(longest, performance.now() - began);
    if (!row?.isConnected) return;
    moved = Math.max(moved, Math.abs(row.getBoundingClientRect().top - (at + went)));
    if (!by) return;
    glided++;
    if (from > went && Math.abs(scroll.scrollTop - (from - went)) > 0.5) moves++;
  };
  scroll.dispatchEvent(new WheelEvent("wheel", { deltaY: -1 }));
  // The way up starts twelve screens from the top of what was first read, as the scroll bar goes there: rows there were never drawn, and the turns before come soon.
  scroll.scrollTop = 12 * scroll.clientHeight;
  await sleep(300);
  for (let flick = 0; flick < 8 && scroll.scrollTop > 0; flick++) {
    for (let frame = 0; frame < 30 && scroll.scrollTop > 0; frame++) await step(100);
    for (let frame = 0; frame < 25; frame++) await step(0);
  }
  watcher.disconnect();
  mark.remove();
  note("px what was read moved", moved);
  note("frames the chat moved the view", moves);
  note("frames gliding", glided);
  note("ms longest frame", longest);
  expect(moved <= 1 && !moves, `what was read moved ${Math.round(moved)} px by itself, and the chat moved the view in ${moves} of ${glided} gliding frames`);
});

measure("scroll a long chat a screen", async (round) => {
  if (!round) {
    scroll.scrollTop = scroll.scrollHeight;
    await sleep(300);
  }
  scroll.scrollTop += (round < 12 ? -1 : 1) * scroll.clientHeight;
}, { repeat: 24, budget: 40, frame: 100 });

measure("type a key in a chat", (round) => {
  const box = one<HTMLTextAreaElement>("textarea", chat);
  box.focus();
  box.value += "Measuring how the composer keeps up"[round % 35];
  box.dispatchEvent(new InputEvent("input", { bubbles: true, data: "x", inputType: "insertText" }));
}, { repeat: 30, budget: 40, frame: 100 });
