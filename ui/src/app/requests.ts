// Requests to the core: through Tauri in the desktop window, or over HTTP to
// `noema-ade-cli serve` in a browser.

import type { FilesReply, PaneReply } from "../shared/types";
import { complain } from "./toast";

/** Tauri's interface, in the desktop window only. */
export const tauri = window.__TAURI__;

/**
 * Sends one request down a route: "map" for domains and sessions, "pane" for a
 * terminal, "chat" for a session's record, "files" for a folder's files,
 * "hosts" for the machines reached over SSH, "usage" for the tokens the agents
 * used, "limits" for how much of each plan is used, "search" for the sessions
 * in which a phrase was said, "monitor" for what the machine is doing, "fonts"
 * for the installed typefaces, "schedule" for a routine's schedule in words.
 */
export async function send<Reply = unknown>(route: string, request: unknown): Promise<Reply> {
  if (tauri) {
    try {
      return await tauri.core.invoke<Reply>(route, { request });
    } catch (error) {
      throw new Error(String(error));
    }
  }
  const response = await fetch(`/${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
}

/** Where the page loads the file the core gave `address` for: by the window's own scheme, or from the server a browser reached. */
export const sourceOf = (address: string) => (tauri ? `ade-file://localhost/${address}` : `/file/${address}`);

const PICTURE_MOST = 8 << 20; // The largest picture read to be sent to an agent, in bytes.

/** The picture at `path` as a `data:` address, to send to an agent, or null for what is none or too large to send. */
export async function pictureAt(path: string): Promise<string | null> {
  const file = (await send<FilesReply>("files", { command: "read", args: { path } }).catch(() => null))?.file;
  if (file?.shows !== "picture" || file.stamp!.size > PICTURE_MOST) return null;
  const answer = await fetch(sourceOf(file.address!)).catch(() => null);
  if (!answer?.ok) return null; // It changed since it was looked at.
  const picture = await answer.blob();
  return new Promise((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => done(null);
    reader.readAsDataURL(picture);
  });
}

export const paneCall = (command: string, args: object) => send<PaneReply>("pane", { command, args });

/** Each path as the system names it, with `~` and links followed, so two spellings of one folder compare equal; as given where that fails. */
export const realPaths = async (paths: string[]) => (await send<FilesReply>("files", { command: "real", args: { paths } }).catch(() => null))?.paths ?? paths;
/** Shows a file or a folder in the Finder, or opens an address in the browser. */
export const showOutside = (path: string) => send("files", { command: "outside", args: { path } }).catch(complain);

/** Shows a file or a folder in its folder, in the Finder. */
export const revealOutside = (path: string) => send("files", { command: "outside", args: { path, reveal: true } }).catch(complain);

/**
 * Asks the person for a folder, or a file, in the system's own panel,
 * starting from `start`. Answers a folder as it is typed, from `~`, a file by
 * its whole path, and nothing when they cancel.
 */
export async function choose(start: string, folder = true) {
  const reply = await send<FilesReply>("files", { command: "choose", args: { folder, start } }).catch(complain);
  return reply?.chosen;
}

// Each folder field with a folder button beside it fills from the panel, and
// says so as typing would. The button keeps the field's focus, so a box that
// closes when the field loses it stays.
for (const field of document.querySelectorAll<HTMLElement>(".chooses")) {
  const [input, pick] = [field.querySelector("input")!, field.querySelector("button")!];
  pick.addEventListener("mousedown", (event) => event.preventDefault());
  pick.addEventListener("click", async () => {
    const chosen = await choose(input.value.trim() || "~");
    if (!chosen) return;
    input.value = chosen;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("chosen"));
  });
}
