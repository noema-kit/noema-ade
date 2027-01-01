# Phone

A phone is given a page of its own by a second server inside the app, the door. The window stays the one place that speaks to an agent: what a phone reads, the core answers, and what a phone asks to be done, the window's page does. [Design › Phone](../design/phone.md) says what a person sees.

```mermaid
flowchart LR
    P["Phone: ui/phone.html"] -->|/phone, /chat, with its token| D["Door: noema-ade-cli"]
    D --> C["noema-ade-core"]
    C -->|records, feeds, the board| D
    C -->|acts, as calls for the page| W["Window's page"]
    W -->|control stand, each answer| C
    W --> A["A session's chat and its agent"]
```

## The door

`commands/door.rs` of the CLI library is a server of its own, opened by the app where Settings says and shut when dropped, which frees its port at once. It may stand on an address a whole network reaches, so it trusts only a paired phone's token:

- **Its own name.** A request is answered only under the `Host` the door was given: the address it listens on, and the host of the link when a proxy stands in front.
- **The token.** Every request but `pair` carries `Authorization: Bearer` with a paired phone's token. One without is answered 401, which the page takes for word to pair.
- **Bodies.** A paired phone's body is read up to 1 MiB, anyone else's up to 4 KiB, which is a pairing and no more. A small refused body is still taken off the line, so the refusal arrives.
- **Files.** `GET` gives the phone's page and what it loads: its scripts and sheets, a theme's, and the icon. Nothing else of the interface is given. The app hands the files over as it carries them, through `Files::Carried`.
- **Connections.** Sixteen are served at once, each on a thread, as a watch waits. More are answered 503.

The door asks ADE through the trait `Keeps`, so its tests run it against a stand-in. `noema-ade serve` opens no door: its local face answers `/phone` and `/door` to its own page, which is how the interface tests drive the phone's page.

## Awake

While the door is open the app holds `system::Awake`, which runs macOS's `caffeinate -s -w` with the app's own process ID, or `NOEMA_ADE_CAFFEINATE` in tests. That asserts `PreventSystemSleep`, which holds on power alone, and ends when the app does, however it went. Shutting the door lets it go.

## Pairing

`door` in the core holds what Settings asks, as the `door` route: `get`, `set` with whether it is on, the address, the port and the link, `offer`, `rename` and `remove`. The answer is the door's state: the addresses this machine has, read with `sysinfo` and named by interface, those of `en`, `eth` and `wl` first; the paired phones without their tokens; and the code, while one is good.

A code is one random UUID, kept in memory, good once and for ten minutes. Settings shows it as the link `<address>/#pair=<code>` and as that link's QR picture, drawn as SVG by `qrcode`. The page trades the code for a token of two random UUIDs, kept in the phone's `localStorage` and, with the phone's name and when it paired and was last used, in the store's settings under `phone`. The door notes the address a pairing comes from, which no phone can say. For one of 100.64.0.0/10, the range Tailscale gives its devices from, the core runs `tailscale whois --json` on it, or `NOEMA_ADE_TAILSCALE` in tests, in the login shell's environment, and names the phone by the `ComputedName` in the answer. Otherwise the phone goes by the name it sent. A phone that pairs again sends the token it had: the core gives its row a new one, and the old passes no more. Codes and tokens are compared as written. A token's use is written down at most once an hour.

The port is 4271 unless the settings name another. `set` refuses an address this machine does not have, and 127.0.0.1 without a link.

## What a phone asks

`phone::Request` is the `/phone` route, answered by `Ade::phone`:

| Command | Answered by | With |
| --- | --- | --- |
| `pair` | the core | The token |
| `sessions` | the core, from the map's snapshot | Domains, links, sessions, and the keys new sessions were given before their agent chose an ID |
| `board` | the core, as the window last told it | Each session open in the window: title, folder, host, mood, what it waits for, whether it runs as a chat |
| `watch` | the core, from the chat's feed | The pane, the events after the one asked after, the number to ask after next, whether some were missed |
| `send`, `answer`, `stop`, `set`, `start` | the window's page | What the page answered |

`/chat` is the window's own `chat` route, which only reads: a record a stretch at a time, a picture, a sub-agent's record.

## The board

The window's page knows how a session stands: its dot is made there, from what its pane's program says. So the page tells the core, as `control` `stand`, every second when something changed and every five when nothing did. The core gives a phone the last telling if it is under fifteen seconds old, and otherwise says the window is not answering. A phone's question thus never waits on the page.

## The feed

A pane's output has one reader, the window's page, and a chat's events go back with that read. `chat::Feed` keeps each batch for a second reader, by number: `push` as the page reads, tells or answers, `after` to wait for what follows a number, `end` when the pane closes. A feed holds the turn under way and lets the turn before go when the next begins, since the record tells a turn that ended. It keeps at most 4 MiB, and a reader that fell behind is told it missed some, with what the agent last said of itself, and reads the record again. Nothing is written anywhere.

`watch` finds the pane that runs the session as a chat. A reader that followed another pane is told from the start.

## Acts

An act goes the way an agent's tool call goes: `Ade::phone` makes it a `control::Call`, marked `phone`, which the core queues for the window's page as [Tools](tools.md#the-socket) tells. In the page, `app/phone.ts` does it on the session's own chat: `say`, `answer`, `stop`, the pane's `set`, or `startSession`. A session with no tab is opened behind what the person looks at. So one chat holds what waits for a turn's end, whoever typed it, and an answer given on the phone settles the question on the Mac.

A call marked `phone` cannot come from the control socket: the mark is not read from what a pane's program sends.

## The page

`ui/phone.html` is a second entry of the same build. `src/phone/` holds it: `main.ts` the bars, the address and the looks every few seconds; `requests.ts` the two routes and the token; `state.ts` what the Mac last told; `list.ts` the list; `talk.ts` a session, as the window's `makeChat` with `direct` set, lent a phone's ways to send; `starter.ts` New session. The list and the window's list of sessions nest the domains with the same `shared/domains.ts`.

The address names what shows: `#/agent/id` a session, `#new` the form, `#pair=` a code, which is taken out of the address before anything is asked. A new session is listed under a key the window gave it until its agent chooses an ID; `sessions` tells the pair, and the page follows it.

## Tests

- **Core.** `chat::feed` for turns, bounds, waiting and ending; `door` for codes, tokens, addresses and what Settings may keep.
- **Door.** `commands/door.rs` runs the server against a stand-in: the name, the token, body sizes, files, a crowd turned away, and a door shut.
- **Interface.** The suite `phone` runs the phone's page in a frame of the window's page, against the stand-in agents: the list and its nesting, a turn followed and answered both ways, what is typed held by the window, a session opened behind, pairing once, and a session started on a domain.
