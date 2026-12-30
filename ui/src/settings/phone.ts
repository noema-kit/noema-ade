// Settings › Phone: whether paired phones may reach this ADE, where they
// reach it, the code to pair one with, and the phones paired. The core keeps
// it all, and the window opens the door where this page says.

import { ago } from "../shared/ago";
import { $, button, el, hold } from "../shared/dom";
import type { Door } from "../shared/types";

/** Asks the core of the door, and answers how it then stands. */
type Ask = (command: string, args?: object) => Promise<Door>;

/** Where the door listens when a proxy stands in front of it. */
const PROXY = "127.0.0.1";

let ask: Ask = async () => {
  throw new Error("Settings is not ready");
};
let door: Door | null = null;
/** What the last change was refused for, in the core's words. */
let refused = "";

/** Wires the page up: `asks` hands each request to the core. */
export function setupPhone(asks: Ask) {
  ask = asks;
  for (const choice of $("phone-on").children) choice.addEventListener("click", () => set({ on: choice.dataset.value === "on" }));
  $("phone-listen").addEventListener("change", () => {
    const listen = $("phone-listen").value;
    // Behind a proxy the door needs the link it serves, which is typed next.
    if (listen === PROXY && !$("phone-link").value.trim()) return draw(listen);
    set({ listen, link: listen === PROXY ? $("phone-link").value : null });
  });
  $("phone-link").addEventListener("change", () => set({ listen: PROXY, link: $("phone-link").value }));
  $("phone-link").addEventListener("keydown", (event) => event.key === "Enter" && $("phone-link").blur());
  $("phone-offer").addEventListener("click", () => change(() => ask("offer")));
}

/** Shows the page as the door stands now. */
export async function showPhone() {
  await change(() => ask("get"));
}

/** Asks the core for a change, and draws how the door then stands, or says why it stayed as it was. */
async function change(asked: () => Promise<Door>) {
  try {
    door = await asked();
    refused = "";
  } catch (error) {
    refused = (error as Error).message;
  }
  draw();
}

/** Keeps the door as it stands but for `part`. An address not chosen yet is the first this Mac has. */
function set(part: Partial<Pick<Door, "on" | "listen" | "link">>) {
  if (!door) return;
  const listen = door.listen || door.addresses[0]?.address || PROXY;
  return change(() => ask("set", { on: door!.on, listen, link: door!.link, ...part }));
}

/** Draws the page. `chosen` is an address picked and not kept yet, as a proxy's is before its link is typed. */
function draw(chosen?: string) {
  if (!door) return;
  const { on, addresses, offer, devices } = door;
  const listen = chosen ?? (door.listen || addresses[0]?.address || PROXY);
  for (const choice of $("phone-on").children) choice.classList.toggle("on", (choice.dataset.value === "on") === on);
  const option = (value: string, text: string) => el("option", { value, textContent: text, selected: value === listen });
  // An address kept that this Mac no longer has stays listed, so it shows as what is kept.
  const gone = listen !== PROXY && !addresses.some((own) => own.address === listen);
  hold($("phone-listen"), ...addresses.map((own) => option(own.address, `${own.address} · ${own.name}`)), gone && option(listen, `${listen} · not this Mac's now`), option(PROXY, "Behind a proxy"));
  $("phone-proxy").hidden = listen !== PROXY;
  if (document.activeElement !== $("phone-link")) $("phone-link").value = door.link ?? "";
  // Behind a proxy the link's own field says where phones go.
  $("phone-address").textContent = on && listen !== PROXY ? `http://${door.listen}:${door.port}` : "";

  // The code, on a white plate whatever the theme, as a phone's camera wants it.
  const drawn = offer && new DOMParser().parseFromString(offer.picture, "image/svg+xml").documentElement;
  hold($("phone-code"), drawn && document.importNode(drawn, true));
  $("phone-code").hidden = !offer;
  $("phone-offer").textContent = offer ? "New code" : "Show code";
  $("phone-offer").disabled = !on;
  $("phone-offer-note").textContent = offer ? "Scan it with the phone's camera. Good once, for ten minutes." : on ? "A code to scan with the phone's camera." : "Turn phone access on first.";

  hold(
    $("phone-devices"),
    ...devices.map((device) => {
      const used = `Paired ${ago(device.paired)} ago${device.seen > device.paired ? ` · used ${ago(device.seen)} ago` : ""}`;
      // Its name is the person's to change, as two of a kind are told apart by nothing else.
      const name = el("input", { className: "name", value: device.name, ariaLabel: "Name", spellcheck: false, maxLength: 40 });
      name.addEventListener("keydown", (event) => event.key === "Enter" && name.blur());
      name.addEventListener("change", () => change(() => ask("rename", { device: device.id, name: name.value })));
      const remove = button("", "Remove", "This phone passes no more", () => change(() => ask("remove", { device: device.id })));
      return el("li", { className: "field host" }, el("div", {}, name, el("p", { className: "note", textContent: used })), el("span", { className: "actions" }, remove));
    }),
  );
  const trouble = refused || door.trouble || "";
  $("phone-trouble").textContent = trouble;
  $("phone-trouble").hidden = !trouble;
}
