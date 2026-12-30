// The page a paired phone is given: one column. It shows the sessions
// (`list.ts`), one of them as a chat (`talk.ts`), or a new one to start
// (`starter.ts`). The Mac stays where everything runs: this page asks it
// (`requests.ts`), keeps what it last told (`state.ts`) and shows that.

import { icon } from "../app/icons";
import { button, el } from "../shared/dom";
import type { SessionKey } from "../shared/types";
import { makeList } from "./list";
import { ask, paired, pairWith, selfName, Unpaired } from "./requests";
import { makeStarter } from "./starter";
import { keyOf, known, type Standing, standing, told } from "./state";
import { openTalk, type Talk } from "./talk";

const BOARD = 3000; // Between looks at how the sessions stand, in milliseconds.
const LISTED = 30000; // Between readings of every session there is.
const TOLD = 4000; // How long a word to the person stays.

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const bar = (...held: (Node | string)[]) => el("header", { className: "bar" }, ...held);
const back = () => button("back", icon("back"), "Sessions", leave);

const list = makeList((session) => go(`#/${keyOf(session)}`));
const starter = makeStarter({ tell, started: (session: SessionKey) => location.replace(`#/${keyOf(session)}`) });
const notice = el("p", { className: "notice", hidden: true });
const title = el("h1");
const dot = el("span", { className: "dot" });
const sessions = el("section", { className: "sessions" }, bar(el("h1", { textContent: "Sessions" }), button("add", icon("add"), "New session", () => go("#new"))), notice, list.node);
const talking = el("section", { className: "talk", hidden: true }, bar(back(), title, dot));
const starting = el("section", { className: "starting", hidden: true }, bar(back(), el("h1", { textContent: "New session" })), starter.node);
const pairing = el("section", { className: "pair", hidden: true }, el("h1", { textContent: "Pair this phone" }), el("p", { textContent: "On the Mac, open Settings › Phone and scan the code it shows." }));
const word = el("p", { className: "word", hidden: true });
document.getElementById("phone")!.append(sessions, talking, starting, pairing, word);

/** The chat that shows, with the session it holds. */
let talk: (Talk & { key: string }) | null = null;
/** Whether the view that shows was reached from the list, so going back is a step back. */
let stepped = false;
let hiding = 0;

/** Says something to the person for a moment, over whatever shows. */
function tell(message: string) {
  word.textContent = message;
  word.hidden = false;
  clearTimeout(hiding);
  hiding = window.setTimeout(() => (word.hidden = true), TOLD);
}

/** Shows the view the address `hash` names, a step on from the list. */
function go(hash: string) {
  stepped = true;
  location.hash = hash;
}

/** Goes back to the list: a step back where the view was reached from it. */
function leave() {
  if (stepped) history.back();
  else location.hash = "";
  stepped = false;
}

/** Brings the chat's bar and its standing up to date with the board. */
function mark() {
  if (!talk) return;
  const stands = standing(talk.key);
  title.textContent = known(talk.key)?.title || "Untitled";
  dot.className = `dot ${stands?.mood ?? "idle"}`;
  talk.held(Boolean(stands) && !stands!.chat && stands!.mood !== "ended");
}

/** Shows what the address names: a session as a chat, New session, or the list. */
function route() {
  const named = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
  const session = named.includes("/") ? known(named) : undefined;
  if (talk && talk.key !== (session ? named : "")) {
    talk.close();
    talk.node.remove();
    talk = null;
  }
  if (session && !talk) {
    talk = { ...openTalk(session, tell), key: named };
    talking.append(talk.node);
  }
  if (named === "new") starter.offer();
  starting.hidden = named !== "new";
  talking.hidden = !talk;
  sessions.hidden = !talking.hidden || !starting.hidden;
  mark();
}

/** Trades the code in the address for this phone's token, where the Mac's code was scanned. */
async function pair() {
  const code = /^#pair=(.+)$/.exec(location.hash)?.[1];
  if (!code) return;
  history.replaceState(null, "", location.pathname);
  // A phone paired before says so, and keeps its row and its name on the Mac.
  const { token } = await ask<{ token: string }>("phone", "pair", { code, name: selfName(navigator.userAgent), was: paired() });
  pairWith(token);
}

/** Reads how the sessions stand, and every so often which there are, for as long as the page is open. */
async function follow() {
  for (let read = 0; ; await sleep(BOARD)) {
    // A page out of sight asks nothing.
    if (document.hidden) continue;
    try {
      if (Date.now() - read > LISTED) {
        Object.assign(told, await ask("phone", "sessions"));
        read = Date.now();
        pairing.hidden = true;
      }
      // The window tells how its sessions stand, and may be away while the Mac still lists them.
      told.board = (await ask<{ board: Standing[] }>("phone", "board")).board;
      notice.hidden = true;
    } catch (error) {
      if (error instanceof Unpaired) {
        pairWith(null);
        pairing.hidden = false;
      } else {
        told.board = [];
        notice.textContent = (error as Error).message;
        notice.hidden = false;
      }
    }
    sessions.classList.toggle("unpaired", !pairing.hidden);
    list.draw();
    // A new session goes by the ID its agent chose, once it has: its chat follows it there.
    const chosen = talk && told.replaced.find(([given]) => keyOf(given) === talk!.key)?.[1];
    if (chosen) location.replace(`#/${keyOf(chosen)}`);
    // One that left the lists under the key it was opened by may have been given another, which the next reading tells.
    else if (talk && !known(talk.key)) read = 0;
    // A session named in the address before it was known opens now.
    if (!talk && location.hash.includes("/")) route();
    mark();
  }
}

// The keyboard covers the page's foot on a phone, so the page takes the height left above it.
const fit = () => {
  document.documentElement.style.setProperty("--tall", `${window.visualViewport?.height ?? innerHeight}px`);
  scrollTo(0, 0);
};
window.visualViewport?.addEventListener("resize", fit);
fit();

addEventListener("hashchange", route);
void pair()
  .catch((error: Error) => tell(error.message))
  .then(() => (route(), follow()));
