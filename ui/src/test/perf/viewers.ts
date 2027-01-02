// Files sized and moved about in beside a chat, each large: a picture of twelve million pixels, a drawing of four thousand shapes and a book of three hundred pages.

import { $ } from "../../shared/dom";
import { openTarget } from "../../side/side";
import { before, note, painted, sleep, test, until } from "../harness";
import { crowd, inView, openChat, pinch, sideFrontName, titled, VIEW } from "../page";

const FRAMES = 30; // How many frames a movement is watched for.

let heavy = "";
before(async () => {
  await crowd();
  heavy = `${titled("Session 0:").folder}/heavy`;
  await openChat(titled("Session 0:"));
});

/** Moves by `step`, told how far along it is from 0 to 1, twice a frame as a trackpad does, and notes how far apart the frames came. */
async function moving(what: string, step: (along: number) => unknown, { median = 20, worst = 100 } = {}) {
  await sleep(300);
  const gaps: number[] = [];
  await painted();
  let last = performance.now();
  for (let frame = 0; frame < FRAMES; frame++) {
    step(frame / FRAMES);
    step((frame + 0.5) / FRAMES);
    const now = await new Promise<number>((done) => requestAnimationFrame(() => setTimeout(() => done(performance.now()))));
    gaps.push(now - last);
    last = now;
  }
  gaps.sort((a, b) => a - b);
  note(`ms a frame ${what}`, gaps[FRAMES / 2], median);
  note("ms at worst", gaps.at(-1)!, worst);
}

async function open(name: string, shown: () => unknown) {
  await openTarget(`${heavy}/${name}`);
  await until(name, () => sideFrontName() === name && shown());
  await sleep(500);
}
const middle = (selector: string) => {
  const { left, top, width, height } = inView(selector).getBoundingClientRect();
  return { clientX: left + width / 2, clientY: top + height / 2 };
};

/** Pinches what `selector` holds larger and smaller again. */
async function pinching(selector: string, most: number) {
  const grip = pinch(inView(selector), middle(selector));
  await moving("as it grows", (along) => grip.to(1 + along * (most - 1)));
  grip.end();
  await sleep(400);
  const back = pinch(inView(selector), middle(selector));
  await moving("as it shrinks", (along) => back.to(1 - along * (1 - 1 / most)));
  back.end();
  await sleep(400);
}
/** Scrolls what `selector` holds by `by` pixels in all. */
const scrolling = (selector: string, by: number) => {
  const box = inView(selector);
  const from = box.scrollTop;
  return moving("as it scrolls", (along) => (box.scrollTop = from + along * by));
};
/** Drags what `selector` holds by the pointer. */
async function dragged(selector: string) {
  const node = inView(selector);
  const { clientX, clientY } = middle(".picture");
  const send = (type: string, by: number) => node.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: clientX - by, clientY: clientY - by }));
  send("pointerdown", 0);
  await moving("as it is dragged", (along) => send("pointermove", along * 300));
  send("pointerup", 300);
}
/** Drags the side panel wider and back. */
async function widening() {
  const edge = $("board-edge");
  const at = edge.getBoundingClientRect();
  const send = (type: string, x: number) => edge.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: at.top + 100 }));
  send("pointerdown", at.left);
  await moving("as its panel widens", (along) => send("pointermove", at.left - 200 * along));
  send("pointermove", at.left);
  send("pointerup", at.left);
}

for (const name of ["photo.png", "plan.svg"]) {
  test(`${name} sized and moved about in`, async () => {
    await open(name, () => document.querySelector<HTMLImageElement>(`${VIEW} .picture img`)?.naturalWidth);
    await pinching(".picture", 6);
    inView(".picture img").dispatchEvent(new MouseEvent("click", { bubbles: true, ...middle(".picture") }));
    await scrolling(".picture", 400);
    await dragged(".picture img");
    await widening();
  });
}
test("book.pdf sized and moved about in", async () => {
  await open("book.pdf", () => document.querySelector(`${VIEW} .page canvas`));
  await pinching(".pdf-box", 4);
  await scrolling(".pdf-box", 3000);
  await widening();
});
