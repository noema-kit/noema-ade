// Noema ADE's page: the window sketched in its head, the drawing of sessions
// sorted by topic, the night sky, and a few small controls. Nothing is fetched
// from another site.

// The sample world of the app's own pictures, as `scripts/screenshots/world.py`
// builds it, kept in step with it by hand. A domain: its name, where it sits,
// and its parents, the first by a full line and a second by a dashed one.
const DOMAINS = [
  ["System", 0, 0],
  ["AI", 640, -250],
  ["PL", 560, 330],
  ["Operating system", -270, -170, "System"],
  ["Kernel", -480, -270, "Operating system"],
  ["File systems", -470, -70, "Operating system"],
  ["Scheduling", -250, -370, "Operating system"],
  ["Storage", -170, 240, "System"],
  ["Networking", -360, 130, "System"],
  ["Memory", 190, 150, "System"],
  ["CXL", 110, 330, "Memory"],
  ["Agents", 450, -420, "AI"],
  ["Tools", 270, -510, "Agents"],
  ["Agent memory", 330, -130, "Memory", "Agents"],
  ["Training", 850, -400, "AI"],
  ["Inference", 880, -130, "AI"],
  ["Rust", 780, 200, "PL"],
  ["Async", 980, 110, "Rust"],
  ["Ownership", 990, 300, "Rust"],
  ["Compilers", 720, 510, "PL"],
  ["Type systems", 410, 520, "PL"],
];

// A session: its title, its agent, its folder, the days since it was worked
// on, 0 for the one at work now, and its domain.
const SESSIONS = [
  ["Trace a page fault through the kernel", "claude", "code/kernel", 0.05, "Kernel"],
  ["Why the scheduler picks this task", "codex", "code/kernel", 3, "Kernel"],
  ["Read the slab allocator", "antigravity", "code/kernel", 0.4, "Kernel"],
  ["Journal replay after a crash", "claude", "code/fs", 1, "File systems"],
  ["Extent trees against block maps", "codex", "code/fs", 20, "File systems"],
  ["Lag and deadlines in EEVDF", "claude", "notes/sched", 6, "Scheduling"],
  ["NVMe queue depth experiments", "codex", "bench/storage", 2, "Storage"],
  ["Write pointers on zoned storage", "claude", "bench/storage", 40, "Storage"],
  ["Zero-copy receive path", "claude", "code/net", 75, "Networking"],
  ["Compaction stalls with huge pages", "claude", "code/kernel", 0.2, "Memory"],
  ["Tiering policy for CXL memory", "antigravity", "notes/cxl", 9, "CXL"],
  ["Design a tool-calling loop", "codex", "code/agent", 0.1, "Agents"],
  ["Hand off between two agents", "claude", "code/agent", 0.6, "Agents"],
  ["Sandbox a shell tool", "codex", "code/agent", 4, "Tools"],
  ["Memory that survives a restart", "claude", "code/agent", 0, "Agent memory"],
  ["Why the loss plateaus early", "antigravity", "ml/train", 15, "Training"],
  ["Batch requests for throughput", "antigravity", "ml/serve", 30, "Inference"],
  ["Quantisation error by layer", "claude", "ml/serve", 88, "Inference"],
  ["Lifetimes in a parser", "claude", "code/parser", 0.3, "Rust"],
  ["Cancel safety in select", "codex", "code/runtime", 2, "Async"],
  ["Split a borrow across a tree", "claude", "code/parser", 12, "Ownership"],
  ["Walk through SSA construction", "claude", "code/compiler", 5, "Compilers"],
  ["Register allocation by colouring", "codex", "code/compiler", 50, "Compilers"],
  ["Bidirectional type checking", "antigravity", "notes/types", 25, "Type systems"],
];

// The session the sketch has open in a tab.
const OPEN = SESSIONS[0][0];

const SVG = "http://www.w3.org/2000/svg";
const TAU = Math.PI * 2;
// Room round the dots for their names and counts.
const ROOM = { left: 58, right: 58, top: 26, bottom: 40 };
// Names run into each other below the first, so a narrow page pans the map;
// above the second the dots would drift apart.
const SCALE = [0.34, 0.5];
const asked = new URLSearchParams(location.search);

/** An element of a drawing, with its attributes and children. */
function svg(tag, attributes = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

/** An element of the page, with its class, text and children. */
function el(tag, className, text, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  node.append(...children);
  return node;
}

/** One of the app's icons, from the page's own set. */
const ico = (name) => svg("svg", { class: "ico", viewBox: "0 0 16 16" }, svg("use", { href: `#i-${name}` }));

/** An agent's logo, with the dot of a session that is alive. */
function logo(agent, live = false) {
  const mark = svg("svg", { class: `logo ${agent}`, viewBox: "0 0 24 24" }, svg("use", { href: `#logo-${agent}` }));
  return live ? el("span", "who live", null, mark) : mark;
}

/** How long ago, as the app's lists say it: 29m, 9h, 3d, 5w. */
function ago(days) {
  if (days * 24 < 1) return `${Math.max(1, Math.round(days * 1440))}m`;
  if (days < 1) return `${Math.floor(days * 24)}h`;
  if (days < 14) return `${Math.floor(days)}d`;
  return days < 60 ? `${Math.floor(days / 7)}w` : `${Math.floor(days / 30)}mo`;
}

/** The domains with what a map draws of each: its sessions, those of its subdomains counted once, its size and how fresh its work is. */
function world() {
  const named = new Map(DOMAINS.map(([name, x, y, ...parents]) => [name, { name, x, y, parents, children: [], own: [] }]));
  for (const domain of named.values()) for (const parent of domain.parents) named.get(parent).children.push(domain);
  for (const [title, agent, folder, days, domain] of SESSIONS) named.get(domain).own.push({ title, agent, folder, days });
  const under = (domain, found = new Set()) => {
    for (const session of domain.own) found.add(session);
    for (const child of domain.children) under(child, found);
    return found;
  };
  const depth = (domain) => (domain.parents.length ? 1 + Math.min(...domain.parents.map((parent) => depth(named.get(parent)))) : 0);
  const byAge = (a, b) => a.days - b.days;
  for (const domain of named.values()) {
    domain.own.sort(byAge);
    domain.children.sort((a, b) => a.name.localeCompare(b.name));
    domain.sessions = [...under(domain)].sort(byAge);
    domain.top = !domain.parents.length;
    domain.depth = depth(domain);
    // As the Noema theme sizes and inks a dot: by its sessions, thinning over three months.
    domain.size = Math.min(8, 2.6 + 1.1 * Math.sqrt(domain.sessions.length)) + (domain.top ? 1.2 : 0);
    domain.ink = Math.round((0.35 + 0.65 * Math.max(0, 1 - domain.sessions[0].days / 90)) * 100);
    // As Galaxy warms a star: 1 for work of today, cooling to 0 over three months.
    domain.warmth = Math.max(0, 1 - Math.log1p(domain.sessions[0].days) / Math.log1p(90));
    domain.live = domain.own.some((session) => session.days === 0);
    domain.near = new Set([domain.name, ...domain.parents, ...domain.children.map((child) => child.name)]);
  }
  const domains = [...named.values()];
  const [xs, ys] = [domains.map((domain) => domain.x), domains.map((domain) => domain.y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return { domains, named, left, top, across: Math.max(...xs) - left, down: Math.max(...ys) - top };
}

/**
 * Brings the sketched window to life: the list's tree, the map and the panel
 * of the domain in hand, which a click on the tree or the map chooses.
 */
function sketch(win) {
  const { domains, named, left, top, across, down } = world();
  const [view, list, panel] = [".map-view", ".w-list", ".domain-panel"].map((part) => win.querySelector(part));
  const state = { focus: named.has(asked.get("domain")) ? asked.get("domain") : "Kernel", hover: null };
  const drawing = svg("svg", { role: "group", "aria-label": "A map of domains. Each dot is a domain, sized by the sessions it holds." });
  view.replaceChildren(drawing);
  let drawn = 0;
  let listed = null;

  const session = (found, depth) => {
    const row = el("p", `row session${found.title === OPEN ? " of-open" : ""}`, null, logo(found.agent, !found.days), el("span", "t", found.title), el("span", "n", found.days ? ago(found.days) : "now"));
    row.style.setProperty("--depth", depth);
    return row;
  };

  // The tree stands open along the way to the domain in hand, as the app's list does.
  const tree = () => {
    if (listed === state.focus) return;
    listed = state.focus;
    const open = new Set();
    for (let at = named.get(state.focus); at; at = named.get(at.parents[0])) open.add(at.name);
    const rows = [];
    const walk = (domain, depth) => {
      const row = el("button", `row domain-row${domain.name === state.focus ? " is-on" : ""}`, null, ico(open.has(domain.name) ? "folderOpen" : "folder"), el("span", "t", domain.name), el("span", "n", String(domain.sessions.length)));
      Object.assign(row, { type: "button", tabIndex: -1 });
      row.dataset.domain = domain.name;
      row.style.setProperty("--depth", depth);
      rows.push(row);
      if (!open.has(domain.name)) return;
      for (const child of domain.children) walk(child, depth + 1);
      for (const found of domain.own) rows.push(session(found, depth + 1));
    };
    for (const domain of domains.filter((each) => each.top).sort((a, b) => a.name.localeCompare(b.name))) walk(domain, 0);
    const first = named.get(SESSIONS[0][4]).own.find((found) => found.title === OPEN);
    list.replaceChildren(
      el("p", "l-head", "Sessions", el("span", "grow"), ico("graph"), ico("add")),
      el("p", "l-label", "Open"),
      session(first, 0),
      el("p", "l-label", "Domains"),
      ...rows,
      el("p", "l-label", "Scheduled"),
    );
  };

  const side = () => {
    const domain = named.get(state.hover ?? state.focus);
    const count = domain.sessions.length;
    const box = el("i", `box${domain.children.length ? " on" : ""}`, null, domain.children.length ? ico("check") : "");
    panel.replaceChildren(
      el("p", "p-head", domain.name, el("span", null, count === 1 ? "1 session" : `${count} sessions`)),
      domain.parents.length ? el("p", "p-parents", "Parents", ...domain.parents.map((parent) => el("span", "chip", parent, ico("close")))) : "",
      el("p", "p-actions", null, el("span", "btn primary", "New session"), el("span", "btn", "Add existing")),
      el("p", "p-check", null, box, "Include subdomains"),
      el("ol", "p-sessions", null, ...domain.sessions.slice(0, 7).map((found) =>
        el("li", null, null,
          el("p", "s-title", null, el("span", "t", found.title), el("span", "open", "Open"), ico("close")),
          el("p", "s-meta", null, logo(found.agent), el("span", null, `~/${found.folder}`), found.days ? el("span", "n", ago(found.days)) : el("span", "n working", "working")),
        ),
      )),
      el("p", "p-foot", null, el("span", "btn", "Add subdomain"), el("span", "btn danger", "Delete")),
    );
  };

  const mark = () => {
    const { focus, hover } = state;
    for (const node of drawing.querySelectorAll(".domain")) {
      const name = node.dataset.name;
      node.classList.toggle("is-focus", name === focus);
      node.classList.toggle("is-dim", hover !== null && !named.get(hover).near.has(name));
      node.setAttribute("tabindex", name === focus ? "0" : "-1");
      node.setAttribute("aria-pressed", String(name === focus));
    }
    for (const line of drawing.querySelectorAll(".link")) {
      const ends = [line.dataset.from, line.dataset.to];
      line.classList.toggle("is-lit", ends.includes(focus) || ends.includes(hover));
      line.classList.toggle("is-dim", hover !== null && !ends.includes(hover));
    }
    tree();
    side();
  };

  const draw = () => {
    const width = view.clientWidth;
    if (!width || width === drawn) return;
    const first = !drawn;
    drawn = width;
    // The map fills its pane, and in a window of no set height it takes what its width gives.
    const fits = [(width - ROOM.left - ROOM.right) / across];
    if (getComputedStyle(win).getPropertyValue("--tall").trim() !== "free") fits.push((view.clientHeight - ROOM.top - ROOM.bottom) / down);
    const scale = Math.min(SCALE[1], Math.max(SCALE[0], ...[Math.min(...fits)]));
    const [wide, tall] = [Math.round(across * scale + ROOM.left + ROOM.right), Math.round(down * scale + ROOM.top + ROOM.bottom)];
    const at = (domain) => [ROOM.left + (domain.x - left) * scale, ROOM.top + (domain.y - top) * scale];
    drawing.setAttribute("viewBox", `0 0 ${wide} ${tall}`);
    drawing.setAttribute("width", wide);
    drawing.setAttribute("height", tall);

    const links = svg("g", { class: "links" });
    const dots = svg("g", { class: "domains" });
    for (const domain of domains) {
      const [x, y] = at(domain);
      domain.parents.forEach((parent, index) => {
        const from = named.get(parent);
        const [fx, fy] = at(from);
        const length = Math.hypot(x - fx, y - fy);
        const [ux, uy] = [(x - fx) / length, (y - fy) / length];
        const [start, end] = [from.size + 4, length - domain.size - 4];
        if (end <= start) return;
        links.append(svg("line", {
          class: index ? "link second" : "link",
          "data-from": parent,
          "data-to": domain.name,
          x1: fx + ux * start, y1: fy + uy * start, x2: fx + ux * end, y2: fy + uy * end,
          // The line is drawn after the dot it leaves, and is as long as itself when it inks in.
          style: `--wait: ${domain.depth * 170 - 90}ms; --length: ${Math.ceil(end - start)}`,
        }));
      });
      const count = domain.sessions.length;
      // The count sits outside the ring a chosen domain wears, up and to the right,
      // or to the left when a line leaves the dot that way.
      const ring = domain.size + 7.5;
      const lines = [...domain.parents.map((parent) => named.get(parent)), ...domain.children].map((other) => Math.atan2(other.y - domain.y, other.x - domain.x) * 180 / Math.PI);
      const taken = (angle) => lines.some((line) => Math.abs(line - angle) < 35);
      const hand = taken(-45) && !taken(-135) ? -1 : 1;
      dots.append(svg("g", {
        class: `domain${domain.top ? " top-domain" : ""}${domain.live ? " live" : ""}`,
        "data-name": domain.name,
        role: "button",
        "aria-label": `${domain.name}, ${count === 1 ? "1 session" : `${count} sessions`}`,
        transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})`,
        style: `--wait: ${domain.depth * 170}ms`,
      },
        svg("circle", { class: "reach", r: 20 }),
        svg("circle", { class: "halo", r: ring }),
        domain.live ? svg("circle", { class: "running", r: domain.size + 4.5 }) : "",
        domain.top ? svg("circle", { class: "ring", r: domain.size + 3.5 }) : "",
        svg("circle", { class: "dot", r: domain.size, style: `fill: color-mix(in srgb, var(--map-node) ${domain.ink}%, var(--map-faded))` }),
        svg("text", { class: "name", y: domain.top ? 26 : 19, "text-anchor": "middle" }, domain.name),
        svg("text", { class: "count", x: (hand * (ring * 0.71 + 1.5)).toFixed(1), y: (1 - ring * 0.71).toFixed(1), "text-anchor": hand < 0 ? "end" : "start" }, String(count)),
      ));
    }
    drawing.replaceChildren(links, dots);
    // Only the first drawing inks in; one made again for a new width stands at once.
    drawing.classList.toggle("inking", first);
    if (first) setTimeout(() => drawing.classList.remove("inking"), 1600);
    mark();
    // A map wider than its view fades at the sides, and starts with the domain in hand in sight.
    view.classList.toggle("pans", wide > width);
    if (wide > width) view.scrollLeft = at(named.get(state.focus))[0] - width / 2;
  };

  const domainOf = (event) => event.target.closest?.(".domain")?.dataset.name ?? null;
  drawing.addEventListener("pointerover", (event) => {
    if (event.pointerType !== "mouse" || state.hover === domainOf(event)) return;
    state.hover = domainOf(event);
    mark();
  });
  drawing.addEventListener("pointerleave", () => {
    if (state.hover === null) return;
    state.hover = null;
    mark();
  });
  drawing.addEventListener("click", (event) => {
    const name = domainOf(event);
    if (!name) return;
    state.focus = name;
    mark();
  });
  list.addEventListener("click", (event) => {
    const name = event.target.closest("[data-domain]")?.dataset.domain;
    if (!name) return;
    state.focus = name;
    mark();
  });
  // One stop for the Tab key; the arrows go from domain to domain.
  drawing.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = domains.findIndex((domain) => domain.name === state.focus);
    state.focus = domains[(index + step + domains.length) % domains.length].name;
    mark();
    drawing.querySelector(".domain.is-focus").focus();
  });

  new ResizeObserver(draw).observe(view);
  draw();
}

/** Makes a row of tabs show one view of the window at a time, with its words, by a click, the arrows, or `?show=` in the address. */
function tabs(row) {
  const all = [...row.querySelectorAll("[role=tab]")];
  const shown = (tab) => tab.getAttribute("aria-controls");
  const choose = (chosen, keys = false) => {
    for (const tab of all) {
      tab.setAttribute("aria-selected", String(tab === chosen));
      tab.tabIndex = tab === chosen ? 0 : -1;
      for (const part of document.querySelectorAll(`#${shown(tab)}, [data-caption="${shown(tab)}"]`)) part.hidden = tab !== chosen;
    }
    document.getElementById(shown(chosen)).closest(".window").dataset.view = shown(chosen).replace("view-", "");
    if (keys) chosen.focus();
  };
  row.addEventListener("click", (event) => {
    const tab = event.target.closest("[role=tab]");
    if (tab) choose(tab);
  });
  row.addEventListener("keydown", (event) => {
    const index = all.indexOf(document.activeElement);
    const to = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: all.length - 1 }[event.key];
    if (index < 0 || to === undefined) return;
    event.preventDefault();
    choose(all[(to + all.length) % all.length], true);
  });
  row.hidden = false;
  choose(all.find((tab) => shown(tab) === `view-${asked.get("show")}`) ?? all[0]);
}

/** Draws a thread from each session in an agent's history to the same session under its topic, and lights the one pointed at. */
function threads(figure) {
  const drawing = figure.querySelector(".threads");
  const draw = () => {
    const box = figure.getBoundingClientRect();
    drawing.setAttribute("viewBox", `0 0 ${box.width} ${box.height}`);
    const drawn = [];
    for (const from of figure.querySelectorAll(".sort-from [data-s]")) {
      const to = figure.querySelector(`.sort-to [data-s="${from.dataset.s}"]`);
      const [a, b] = [from, to].map((row) => row.getBoundingClientRect());
      if (!a.width || !b.width) continue;
      const x1 = from.closest(".card").getBoundingClientRect().right - box.left;
      const x2 = to.closest(".card").getBoundingClientRect().left - box.left;
      const [y1, y2] = [a.top + a.height / 2 - box.top, b.top + b.height / 2 - box.top];
      const bend = (x2 - x1) / 2;
      const common = { class: from.dataset.agent, "data-s": from.dataset.s };
      drawn.push(
        svg("path", { ...common, d: `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}` }),
        svg("circle", { ...common, cx: x1, cy: y1, r: 2.5 }),
        svg("circle", { ...common, cx: x2, cy: y2, r: 2.5 }),
      );
    }
    drawing.replaceChildren(...drawn);
  };
  const light = (event) => {
    const one = event.type === "pointerover" ? event.target.closest("[data-s]")?.dataset.s : undefined;
    figure.classList.toggle("has-lit", Boolean(one));
    for (const part of figure.querySelectorAll("[data-s]")) part.classList.toggle("is-lit", part.dataset.s === one);
  };
  figure.addEventListener("pointerover", light);
  figure.addEventListener("pointerleave", light);
  new ResizeObserver(draw).observe(figure);
  draw();
}

// The night sky is painted as the Galaxy theme paints it, in `ui/themes/galaxy/map.ts`:
// each domain a star of light coloured by how recently it was worked on, over
// glowing gas and far stars.
const REACH = 9; // A star's light dies out this many core radii from its middle.
const TILE = 480; // Side of the repeating tile of far stars.
// Blackbody colours, coolest first: a star worked on today burns blue-white, and cools to amber.
const HEAT = ["#ffb46b", "#ffd1a3", "#ffe4ce", "#fff3ef", "#e6ebff", "#c9d7ff", "#aabfff"];
// How long a kind of star's four spikes run, in core radii, and how strong they are.
const SPIKES = { top: [8.8, 1], lit: [6.6, 0.8] };
const DUST = [
  { seed: 11, count: 110, size: 0.8 },
  { seed: 23, count: 46, size: 1.1 },
  { seed: 37, count: 16, size: 1.4 },
];
// What the gas glows with, and the share of clouds that take each colour.
const GAS = [
  [[1.5, 3, 7.8], 0.45],
  [[5.8, 3.7, 2.3], 0.2],
  [[0.8, 4, 5], 0.2],
  [[5.4, 2.2, 3.4], 0.15],
];
const SPACE = [3, 4, 9]; // The sky where no gas glows.

const fade = (colour, alpha) => colour + Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, "0");

/** Random numbers that repeat from a seed, so the sky is the same on every visit. */
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Paints once onto a surface that is never shown, to draw from it after. */
function paint(width, height, draw) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  draw(canvas.getContext("2d"));
  return canvas;
}

/** A star's light: a white core, a bloom in its colour and four thin spikes. */
function starlight(size, tint, [reach, strength]) {
  return paint(size, size, (ctx) => {
    const [half, core] = [size / 2, size / 2 / REACH];
    ctx.translate(half, half);
    ctx.globalCompositeOperation = "lighter";
    const bloom = ctx.createRadialGradient(0, 0, 0, 0, 0, half);
    for (const [radii, alpha] of [[0, 1], [0.7, 1], [1, 0.86], [1.5, 0.42], [2.5, 0.17], [4, 0.066], [6.5, 0.018], [REACH, 0]]) {
      bloom.addColorStop(radii / REACH, fade(radii < 1 ? "#ffffff" : tint, alpha));
    }
    ctx.fillStyle = bloom;
    ctx.fillRect(-half, -half, size, size);
    const [length, width] = [reach * core, core * 0.17];
    const beam = ctx.createLinearGradient(0, 0, length, 0);
    beam.addColorStop(0, fade("#ffffff", strength));
    beam.addColorStop(0.3, fade(tint, strength * 0.5));
    beam.addColorStop(1, fade(tint, 0));
    ctx.fillStyle = beam;
    for (let spike = 0; spike < 4; spike += 1) {
      ctx.beginPath();
      ctx.moveTo(0, -width);
      ctx.quadraticCurveTo(length * 0.25, -width * 0.3, length, 0);
      ctx.quadraticCurveTo(length * 0.25, width * 0.3, 0, width);
      ctx.fill();
      ctx.rotate(TAU / 4);
    }
  });
}

/** One tile of far stars, which repeats across the whole sky. */
function dust({ seed, count, size }, ratio) {
  return paint(TILE * ratio, TILE * ratio, (ctx) => {
    const next = random(seed);
    ctx.scale(ratio, ratio);
    for (let speck = 0; speck < count; speck += 1) {
      const [x, y] = [8 + next() * (TILE - 16), 8 + next() * (TILE - 16)];
      const radius = 0.3 + next() ** 3 * size;
      ctx.fillStyle = fade(HEAT[Math.floor(next() * HEAT.length)], 0.22 + 0.6 * next());
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, TAU);
      ctx.fill();
    }
  });
}

/** The glowing gas behind everything: a faint band from the lower left to the upper right. */
function nebula() {
  const [cols, rows, scale] = [300, 190, 4];
  const gas = new Float32Array(cols * rows * 3);
  const next = random(1977);
  // A place in the band, which is densest down its middle and widest halfway along.
  const along = (width = 1) => {
    const far = next();
    const across = (next() + next() + next() - 1.5) * (0.07 + 0.12 * Math.sin(far * Math.PI));
    return [far * 1.3 - 0.15, 1 - far + across * width];
  };
  const cloud = ([u, v], radius, change) => {
    const [cx, cy, reach] = [u * cols, v * rows, radius * 2];
    for (let y = Math.max(0, Math.floor(cy - reach)); y < Math.min(rows, cy + reach); y += 1) {
      for (let x = Math.max(0, Math.floor(cx - reach)); x < Math.min(cols, cx + reach); x += 1) {
        change((y * cols + x) * 3, Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / radius ** 2));
      }
    }
  };
  // A few wide clouds give the band its body, many small ones its texture, and dark lanes of dust then cut through it.
  for (let puff = 0; puff < 260; puff += 1) {
    const wide = puff < 60;
    let pick = next();
    const [colour] = GAS.find(([, share]) => (pick -= share) < 0) ?? GAS[0];
    const strength = wide ? 0.46 : 0.28 + 0.66 * next();
    cloud(along(), cols * (wide ? 0.06 + 0.1 * next() : 0.012 + 0.035 * next()), (at, fall) => {
      for (let channel = 0; channel < 3; channel += 1) gas[at + channel] += colour[channel] * strength * fall;
    });
  }
  for (let lane = 0; lane < 34; lane += 1) {
    const depth = 0.25 + 0.45 * next();
    cloud(along(0.5), cols * (0.012 + 0.03 * next()), (at, fall) => {
      for (let channel = 0; channel < 3; channel += 1) gas[at + channel] *= 1 - depth * fall;
    });
  }
  return paint(cols * scale, rows * scale, (ctx) => {
    const image = ctx.createImageData(cols * scale, rows * scale);
    for (let y = 0; y < image.height; y += 1) {
      const fy = Math.min(rows - 1.001, y / scale);
      const [row, lower] = [Math.floor(fy), fy % 1];
      for (let x = 0; x < image.width; x += 1) {
        const fx = Math.min(cols - 1.001, x / scale);
        const [col, right] = [Math.floor(fx), fx % 1];
        const [above, below] = [(row * cols + col) * 3, ((row + 1) * cols + col) * 3];
        const [at, grain] = [(y * image.width + x) * 4, Math.random() - 0.5];
        for (let channel = 0; channel < 3; channel += 1) {
          const high = gas[above + channel] + (gas[above + 3 + channel] - gas[above + channel]) * right;
          const low = gas[below + channel] + (gas[below + 3 + channel] - gas[below + channel]) * right;
          image.data[at + channel] = SPACE[channel] + high + (low - high) * lower + grain;
        }
        image.data[at + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    // Stars too far to tell apart, thickest where the gas is.
    for (let speck = 0; speck < 900; speck += 1) {
      const [u, v] = along(1.3);
      ctx.fillStyle = fade("#dfe6ff", 0.05 + 0.2 * next());
      ctx.beginPath();
      ctx.arc(u * image.width, v * image.height, 0.4 + 0.5 * next(), 0, TAU);
      ctx.fill();
    }
  });
}

/** Paints the sample world as a night sky across a section, again whenever its size changes. */
function night(canvas) {
  const section = canvas.parentElement;
  const { domains, named, left, top, across, down } = world();
  const lights = new Map();
  let gas = null;
  let tiles = null;
  let size = "";

  const draw = () => {
    const [width, height] = [section.clientWidth, section.clientHeight];
    const ratio = Math.min(2, devicePixelRatio || 1);
    if (!width || size === `${width} ${height} ${Boolean(gas)}`) return;
    size = `${width} ${height} ${Boolean(gas)}`;
    Object.assign(canvas, { width: width * ratio, height: height * ratio });
    const ctx = canvas.getContext("2d");
    ctx.scale(ratio, ratio);
    ctx.fillStyle = `rgb(${SPACE})`;
    ctx.fillRect(0, 0, width, height);
    if (gas) {
      const grow = Math.max(width / gas.width, height / gas.height) * 1.12;
      ctx.drawImage(gas, (width - gas.width * grow) / 2, (height - gas.height * grow) / 2, gas.width * grow, gas.height * grow);
    }
    tiles ??= DUST.map((layer) => dust(layer, ratio));
    tiles.forEach((tile, layer) => {
      for (let x = -layer * 130; x < width; x += TILE) for (let y = -layer * 90; y < height; y += TILE) ctx.drawImage(tile, x, y, TILE, TILE);
    });

    // The sky's map lies to the right of the words on a wide page, and above them on a narrow one.
    const wide = width > 860;
    const area = wide ? { x: width * 0.38, y: 30, w: width * 0.6, h: height - 70 } : { x: 0, y: 20, w: width, h: height * 0.52 };
    const scale = wide ? Math.min(0.52, (area.w - 140) / across, (area.h - 90) / down) : Math.min(0.52, (area.h - 70) / down);
    const shrink = Math.min(1, Math.max(0.62, scale / 0.4));
    const at = (domain) => [area.x + (area.w - across * scale) / 2 + (domain.x - left) * scale, area.y + (area.h - down * scale) / 2 + (domain.y - top) * scale];
    const core = (domain) => Math.min(10.5, 3.1 + 1.55 * Math.sqrt(domain.sessions.length)) * shrink;

    // A link thins from its parent to its subdomain.
    ctx.beginPath();
    for (const domain of domains) {
      const [x2, y2] = at(domain);
      for (const parent of domain.parents) {
        const from = named.get(parent);
        const [x1, y1] = at(from);
        const length = Math.hypot(x2 - x1, y2 - y1);
        const [start, end] = [core(from) + 7, length - core(domain) - 7];
        if (end <= start) continue;
        const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
        const [ax, ay, bx, by] = [x1 + ux * start, y1 + uy * start, x1 + ux * end, y1 + uy * end];
        ctx.moveTo(ax - uy * 0.62, ay + ux * 0.62);
        ctx.lineTo(bx - uy * 0.22, by + ux * 0.22);
        ctx.lineTo(bx + uy * 0.22, by - ux * 0.22);
        ctx.lineTo(ax + uy * 0.62, ay - ux * 0.62);
        ctx.closePath();
      }
    }
    ctx.fillStyle = fade("#8ea2d8", 0.34);
    ctx.fill();

    ctx.globalCompositeOperation = "lighter"; // Light adds up where two stars overlap.
    for (const domain of domains) {
      const [x, y] = at(domain);
      const half = core(domain) * REACH;
      const kind = domain.top ? "top" : "lit";
      const tint = HEAT[Math.round(domain.warmth * (HEAT.length - 1))];
      const pixels = Math.min(512, Math.max(32, 2 ** Math.ceil(Math.log2(half * 2 * ratio))));
      const name = `${kind} ${tint} ${pixels}`;
      if (!lights.has(name)) lights.set(name, starlight(pixels, tint, SPIKES[kind]));
      ctx.globalAlpha = 0.62 + 0.38 * domain.warmth;
      ctx.drawImage(lights.get(name), x - half, y - half, half * 2, half * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    // Names in the theme's serif, italic but for the roots, and counts in its amber.
    ctx.textAlign = "center";
    for (const domain of domains) {
      if (scale < 0.3 && !domain.top) continue;
      const [x, y] = at(domain);
      ctx.font = domain.top ? '500 17px ui-serif, "New York", "Iowan Old Style", Georgia, serif' : 'italic 400 14.5px ui-serif, "New York", "Iowan Old Style", Georgia, serif';
      ctx.fillStyle = fade("#e6e8ee", domain.top ? 0.96 : 0.5 + 0.4 * domain.warmth);
      ctx.fillText(domain.name, x, y + core(domain) + (domain.top ? 24 : 19));
      ctx.font = "600 11px system-ui, sans-serif";
      ctx.fillStyle = fade("#e3c89b", 0.9);
      ctx.fillText(String(domain.sessions.length), x + core(domain) + 9, y - core(domain) - 3);
    }
  };

  new ResizeObserver(draw).observe(section);
  draw();
  // The gas takes a moment to paint, so the stars stand first.
  setTimeout(() => {
    gas = nebula();
    draw();
  }, 60);
}

for (const win of document.querySelectorAll(".window.scripted")) sketch(win);
for (const row of document.querySelectorAll("[role=tablist]")) tabs(row);
for (const figure of document.querySelectorAll(".sort")) threads(figure);

// A session turns between its chat and its terminal.
for (const button of document.querySelectorAll("[data-flip]")) {
  button.addEventListener("click", () => {
    const faces = button.closest("[data-face]");
    const terminal = faces.dataset.face !== "term";
    faces.dataset.face = terminal ? "term" : "chat";
    button.setAttribute("aria-pressed", String(terminal));
  });
}

// The sky is painted as it nears the window, or a little after the page opens.
for (const canvas of document.querySelectorAll(".sky")) {
  let begun = false;
  const begin = () => {
    if (begun) return;
    begun = true;
    night(canvas);
  };
  new IntersectionObserver((seen, watch) => {
    if (!seen.some((each) => each.isIntersecting)) return;
    watch.disconnect();
    begin();
  }, { rootMargin: "800px" }).observe(canvas);
  setTimeout(begin, 4000);
}

for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    const command = document.getElementById(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(command.textContent.trim());
      button.textContent = "Copied";
      setTimeout(() => (button.textContent = "Copy"), 1600);
    } catch {
      // Where the browser refuses, the command is selected, to copy by hand.
      getSelection().selectAllChildren(command);
    }
  });
}
