// What shows work under way, as the turn's stirring mark, moves by the
// page's own frames. In ADE's window on macOS 26, WebKit can leave an
// endless CSS animation unshown for seconds while the page itself draws on
// time: the mark stands still, then jumps when something else is drawn. So
// each endless animation is paused, and a frame loop sets where it stands,
// which WebKit draws with the page, as WebKit bug 229403 suggests. The
// keyframes stay in the style sheet, and change only how a mark is painted:
// one that moved or turned its layer would have WebKit work out every layer
// of the page again at each frame, for as long as a turn lasts. Animations
// that end on their own are left to WebKit, and the loop stops while nothing
// endless runs.

/** When each endless animation started, in the document's time. */
const began = new WeakMap<Animation, number>();
let looping = false;

const endless = (animation: Animation) => animation instanceof CSSAnimation && animation.effect?.getTiming().iterations === Infinity;

function frame(now: number) {
  const moving = document.getAnimations().filter(endless);
  // Every animation is asked before any is moved. Asking one resolves the
  // page's style, and once another has moved that walks every layer of the
  // page, a long chat's every row: once for each animation in each frame.
  const running = moving.filter((animation) => {
    if (!began.has(animation)) began.set(animation, animation.startTime === null ? now : Number(animation.startTime));
    return animation.playState !== "paused";
  });
  for (const animation of running) animation.pause();
  for (const animation of moving) animation.currentTime = now - began.get(animation)!;
  looping = moving.length > 0;
  if (looping) requestAnimationFrame(frame);
}

/** Moves endless animations by the page's frames from now on. */
export function steadyMotion() {
  const start = () => {
    if (looping) return;
    looping = true;
    requestAnimationFrame(frame);
  };
  document.addEventListener("animationstart", start, true);
  start();
}
