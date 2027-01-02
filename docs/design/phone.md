# Phone

A phone reaches ADE as a page the running app serves: no app to install, no relay and no account. The Mac stays where everything runs. The phone lists the sessions, reads one as a chat, tells it something, answers what it asks, and starts a new one. [Architecture › Phone](../architecture/phone.md) says how it is built.

![A paired phone's page, twice: the sessions by domain, and one as a chat that ends with a question and its replies](../assets/screenshots/phone-light.jpg)

## Pairing

- **Turning it on.** Settings › Phone opens the page to phones and chooses where they reach it: one of this Mac's addresses, each named with what it is on, Wi-Fi and Ethernet before a tunnel's. Off, which it is at first, nothing listens.
- **A code.** Show code draws a code to scan with the phone's camera, which opens the page and pairs the phone. A code is good once, for ten minutes, and a new one takes the last one's place.
- **Paired phones.** Each is listed with when it was paired and last used. One that comes over Tailscale has the name Tailscale's own list gives it, as `xiaomi-13`. Any other has the name it gave itself, what it is and its browser, as `iPad · Safari`: a page cannot read the name of the device it shows on. Click a name to change it, so two of a kind are told apart. A phone that pairs again keeps its row and its name. Remove ends a phone's access at once.
- **Where it reaches.** A phone reaches the address chosen and no further: the same Wi-Fi, or a private network both are on, such as a VPN. The page comes over plain HTTP, so anyone on that network could read it. For a network you do not trust, or the open internet, choose Behind a proxy and give the `https://` link the proxy serves: ADE then listens on this Mac alone, and the code leads to the link.

## The list

- **What calls for you.** On top stand the sessions open in the window that need you, are at work, or finished out of sight, each with the dot it has on the Mac. One that waits says what for.
- **Domains.** Below, the domains nest as they do in the window, each a folder with its count. A tap unfolds one: its subdomains, then its own sessions, the latest first. The first eight are listed, and a row at their end shows the rest. What is unfolded is kept on the phone.
- **On no domain.** The latest sessions that lie on no domain close the list.

How the sessions stand is read every few seconds while the page shows, which sessions there are every half minute, and nothing while it is out of sight.

## A session

A tap opens a session as the chat the window draws, in one column. Earlier turns come from its record, and a turn under way is followed as the agent takes it.

- **Telling it.** What is typed goes to the session's chat on the Mac. A session at work holds it until its turn ends, as it does there. One with no tab is opened in a new one first, behind what you look at on the Mac.
- **Answering.** A question or a request for permission is answered on the phone or on the Mac, whichever comes first.
- **Stopping, and settings.** Stop ends the turn. The model and the other settings an agent offers are changed as in the window.
- **A session its terminal runs.** A session that runs in a terminal on the Mac is read on the phone, and takes nothing typed there.

## New session

The + in the list's bar starts a session: an agent, the domain it goes on, a folder on the Mac, with those sessions worked in to choose from, and what to do, which may be left for the chat. The window starts it as a chat in a new tab, behind what you look at, and the phone turns to it.

## Limits

- **Awake.** A phone reaches nothing on a Mac that sleeps. While phone access is on, a Mac on power does not sleep when left idle, its screen locked or off. On battery it sleeps as it is set to. A closed lid may still put it to sleep: that is macOS's to decide.
- **The window does the work.** ADE must be running on the Mac. While its window does not answer, the phone says so, and still lists and reads the sessions.
- **Not on the phone.** No terminal, files, changes or map. Pictures are sent from the Mac.
- **Copying.** A browser copies only on a page that came over `https://`, so the copy buttons work behind such a proxy and not at a plain address.
