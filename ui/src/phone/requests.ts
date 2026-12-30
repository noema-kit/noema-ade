// A phone's requests to the Mac, down the two routes a phone is given:
// `phone`, for the sessions and what to tell them, and `chat`, which only
// reads a session's record. Each carries the token this phone was paired with.

/** Where the token is kept, under the earlier name's prefix as the window's choices are. */
const TOKEN = "noema-deck-phone";

/** The Mac does not know this phone, so it is to be paired. */
export class Unpaired extends Error {}

export const paired = () => localStorage.getItem(TOKEN);

/** What a browser calls itself in */
const BROWSERS: [told: RegExp, name: string][] = [[/MiuiBrowser/, "Mi Browser"], [/SamsungBrowser/, "Samsung Internet"], [/HuaweiBrowser/, "Huawei Browser"], [/Edg(A|iOS)?\//, "Edge"], [/Firefox|FxiOS/, "Firefox"], [/CriOS|Chrome/, "Chrome"], [/Safari/, "Safari"]];

/**
 * The name a device gives itself when it pairs, from what its browser says of it in `agent`: what it is, by its
 * model where an Android browser tells one, and its browser, as `iPad · Safari`. The person renames it on the Mac.
 */
export function selfName(agent: string, touch = navigator.maxTouchPoints > 1) {
  // Chrome says `K` for every model.
  const model = /Android [^;)]*; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(agent)?.[1];
  // An iPad asks for a site as a Mac does, but for its touch.
  const device = /iPhone|iPad/.exec(agent)?.[0] ?? (model && !/^(K|wv|Mobile|Tablet)$/.test(model) ? model : /Android/.exec(agent)?.[0]) ?? (/Macintosh/.test(agent) ? (touch ? "iPad" : "Mac") : "Phone");
  const browser = BROWSERS.find(([told]) => told.test(agent))?.[1];
  return browser ? `${device} · ${browser}` : device;
}

/** Keeps the token the Mac gave this phone, or forgets it. */
export function pairWith(token: string | null) {
  if (token) localStorage.setItem(TOKEN, token);
  else localStorage.removeItem(TOKEN);
}

/** Asks the Mac `command` down `route`, until `signal` gives the asking up. What it refuses is thrown in its own words. */
export async function ask<Reply = unknown>(route: "phone" | "chat", command: string, args?: object, signal?: AbortSignal): Promise<Reply> {
  const token = paired();
  const response = await fetch(`/${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(args ? { command, args } : { command }),
    signal,
  }).catch(() => {
    throw new Error("The Mac cannot be reached");
  });
  if (response.status === 401) throw new Unpaired("This phone is not paired with the Mac");
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? "The Mac refused that");
  return body;
}
