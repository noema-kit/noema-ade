# Visuals: draw in the chat

`visual` draws SVG, or HTML and CSS, in the chat where the person reads your
answer: an architecture, a flow, a sketch of an interface, a comparison, a
chart. The chat places it in the transcript where you called it, in the
theme's colours, light or dark. You cannot see what you drew, and the person
sees it at once, so a visual is planned and checked before it is sent. This
page says how to make one that is whole and well made.

A terminal shows no visual: there your answer says it all.

1. [What to draw with](#what-to-draw-with)
2. [One whole picture](#one-whole-picture)
3. [Plan it before you write it](#plan-it-before-you-write-it)
4. [The canvas](#the-canvas)
5. [The kit](#the-kit)
6. [A diagram, in SVG](#a-diagram-in-svg)
7. [A sketch or a comparison, in HTML](#a-sketch-or-a-comparison-in-html)
8. [A chart, in SVG](#a-chart-in-svg)
9. [Before you send it](#before-you-send-it)
10. [After it is drawn](#after-it-is-drawn)

## What to draw with

Draw when the answer has a shape: parts and how they connect, steps and where
they branch, a screen, options side by side, numbers that differ. Draw it
without being asked when the person asks how something is built, how it
works, how it would look or which to choose. Don't draw to decorate an answer
that words carry.

| The person needs | Use |
| --- | --- |
| An architecture, layers, a pipeline, where data goes: parts you place yourself | `visual`, as SVG |
| A sketch of an interface, options side by side, a card of one record | `visual`, as HTML |
| A few numbers to compare by eye | `visual`, as an SVG chart |
| A sequence between actors, a state machine, tables and their keys, classes, a graph with many crossing links | A `mermaid` block in your answer, which the chat lays out and draws in the same colours |
| Exact values in rows and columns | A Markdown table in your answer |
| Code, a command, a file, a diff | A code block, or `show` |

Mermaid places the boxes for you, which is what those kinds need and why
their result is plain. Where the placing carries meaning, as tiers, groups and
what stands beside what, draw it yourself.

## One whole picture

Draw the whole subject in one visual. The person asked to see the thing, and
several small pictures that each hold a part leave them to put it together
in their head. One picture that holds every part, grouped and connected, is
what they came for.

- **Whole.** Every part your answer names is in it, with its links to the
  others. An architecture shows who calls it, its parts, what they keep and
  what lies outside. A flow runs from what starts it to each way it ends. A
  sketch shows the full screen in one real state, with real words and
  numbers. A comparison has every option on the same rows.
- **Ordered.** Room comes from order, not from leaving things out: tiers for
  what calls what, a frame around what belongs together, one line of detail
  under a name. A whole architecture is most often 8 to 16 boxes in three to
  five tiers. Past about twenty, frame the groups and draw the members only
  of those your answer discusses.
- **Well made.** Boxes of one kind have one size and sit on one grid. Words
  have two sizes. A colour means one thing everywhere and a legend says
  what. Every link is drawn, and labelled where its ends do not explain it.
  Nothing overlaps, nothing is cut off, and the gaps are even.
- **Once.** A second visual answers a second question, as the same system
  seen another way: its structure, then one request passing through it. It
  is never the rest of the first. Don't send a draft and then a better one.

What a box cannot hold goes in your answer: a box carries a name and at most
one short line, and the paragraph or table under the visual carries what each
part does.

## Plan it before you write it

The faults of a drawing come from writing coordinates before the layout is
decided. Decide it first, in your reasoning:

1. **The question.** Say in one sentence what the picture shows, as "how a
   request reaches the database". That sentence is the `title`.
2. **The form.** Structure (tiers and frames), flow (steps and branches),
   sketch, comparison or chart. One form a visual.
3. **The inventory.** List every box with its name and its line of detail,
   and every link with its label. Check the list against your answer: a part
   you will write about is a part you draw.
4. **The grid.** Give each box a tier and a column. Find the widest tier,
   size its boxes from their longest words, and derive every x from that.
   Then give each tier its y. Write the numbers down before any element.
5. **The links.** Route each one along the grid, and look for any that must
   cross a box or another link. Move a box to a better column now, while it
   costs nothing.
6. **The code,** from the plan, tier by tier. Then check it against
   [the list](#before-you-send-it).

## The canvas

The chat draws your code in a space of its own. Nothing in it runs or reaches
out: scripts, event handlers, frames, forms, `<link>`, `<object>` and SVG's
`<animate>` and `<set>` are taken out, and so is any `src` or `href` that is
not `#…` inside the visual or a `data:image/…`. So everything is drawn
inline: no fonts, pictures or libraries from elsewhere, and nothing to click.
Give it no animation either: a transcript stays still.

- **Width.** The chat's column is 800 points wide at its usual setting, 640
  at the narrow one and 1080 at the wide one, and narrower still in a small
  pane. Start an SVG with `viewBox="0 0 760 H"` and `width="760"`: it draws
  at its own size and shrinks to fit a narrower column, words and all. Keep
  everything between x 10 and 750. Don't make the `viewBox` narrower to hug
  small content: centre the content in the 760. HTML fills the column, so
  lay it out to hold from 640 to 1080.
- **Height.** `H` is the lowest thing you drew plus 16. Most visuals stand
  under 520 tall, which shows whole without scrolling.
- **Ground.** The chat's own page shows through. Give the whole no
  background, border or title of its own: the `title` argument names it, and
  your answer introduces it.
- **Light and dark.** Every colour comes from the kit below, which follows
  the person's theme. A colour written as a number, as `#333` or `white`,
  is wrong in one of the two, except inside a mock of another product's
  screen.

## The kit

Every visual starts with these, so most need no `<style>` of their own.

Classes, on SVG elements and HTML elements alike:

| Class | Gives |
| --- | --- |
| `th` | A name: 13 px, semibold, the ink |
| `t` | Plain words: 13 px, the ink |
| `ts` | A line of detail, a label on a link, a legend: 11.5 px, muted |
| `box` | A neutral plate with a hairline edge |
| `c-blue` `c-teal` `c-green` `c-amber` `c-coral` `c-red` `c-pink` `c-purple` `c-gray` | A tinted plate. On a `<g>`, it tints the shapes directly inside and gives its `th`, `t` and `ts` the matching ink |
| `c-accent` | The same in the theme's accent: the one part the answer is about |
| `frame` | A dashed outline with no fill, around what belongs together |
| `arr` | A link with an arrowhead at its end: on a `<line>`, or a `<path>` of straight runs. With `both`, a head at each end. With a `c-` class, line and head take that tint |
| `leader` | A dotted line without a head, from a note to what it is about |

Text with no class takes the ink, so nothing turns black in the dark.

A `<style>` of your own is for what these lack. Give its classes names the
kit does not have: a class you define under one of the kit's names, as
`.box` or `.t`, is yours alone in that visual and takes nothing from the
kit. To change one thing about a kit class, set it on the element, as
`rx="4"` or `style="font-size:12px"`.

Variables, for what the classes don't cover, as `stroke="var(--edge)"` or
`style="color:var(--muted)"`:

| Variable | Is |
| --- | --- |
| `--ink`, `--muted` | Words, and secondary words |
| `--surface`, `--raised`, `--field` | The page, a plate on it, and a faint well |
| `--line`, `--edge` | A hairline, and the stronger one that edges a box |
| `--accent`, `--accent-wash` | The theme's one accent, and its tint over an area |
| `--danger`, `--ready`, `--live` | Failed or blocked, waiting, and running or done |
| `--font-mono` | The face for code and paths |

Colour carries meaning, never order:

- One tint a kind. All services one tint and all stores another, not a new
  colour for each box.
- Two or three tints in a visual, over neutral plates. More reads as noise.
  Take tints that stand apart, as `c-teal` with `c-coral` or `c-purple`, so
  the kinds tell apart at a glance in a quiet theme.
- `c-accent` marks the subject, the one part the question was about, and
  only it. A visual with no such part has no accent. The accent is the
  theme's own colour, a slate blue in one theme and an amber in another, so
  beside `c-accent` use neither `c-blue` nor `c-amber`.
- `c-red`, `c-amber` and `c-green` say failed, waiting and done. Keep them
  for that.
- A dashed edge (`stroke-dasharray="4 3"` on the shape) says planned or
  optional, and a dashed `arr` says a link that is not a direct call.
- Whatever a tint or a dash means, a legend of one row says it, unless the
  labels already do.

## A diagram, in SVG

**Words never wrap and boxes never grow**, so size each box from its words.
Count 7.5 px a letter at 13 px and 6 px at 11.5 px, and a Chinese character
as two letters. A box is as wide as its longest line plus 24. "Search index"
is 12 letters, 90 px, so its box is at least 114 wide. When a line is too
long, shorten the words. A `<tspan>` breaks a line only as a last resort.

**Sizes.** One size for each kind of box:

| Box | Height | Baselines, from its top `y` |
| --- | --- | --- |
| A name | 46 | `th` at y + 27 |
| A name and a line of detail | 52 | `th` at y + 23, `ts` at y + 39 |

Centre words with `text-anchor="middle"` at the box's middle x. Corners are
`rx="8"`, a frame's `rx="12"`.

**Spacing.** 20 or more between boxes in a row. 50 or more between tiers, so
a link and its label fit. 14 or more between a frame and what it holds, with
its name in `ts` at its top left. Rows share their tops, columns share their
middles, and the whole is centred in the 760.

**Links.** A link is an `arr` that runs straight or turns at right angles:
`<path class="arr" d="M300 168 V186 H140 V241"/>`.

- It starts on its source's edge and ends one point short of its target's,
  where the head then touches.
- It runs in the gaps, never through a box or over words. If the straight
  way is taken, turn it along the gap between tiers.
- Links that leave one box for several share a run, as the three from the
  gateway below share y 186. Two that enter one box arrive apart.
- A label is `ts`, beside its link in clear space: 8 to the right of an
  upright run, or above a level one, and clear of a frame's edge as of a
  box. Label a link when its ends don't say what passes, as a protocol, a
  payload or a condition.
- Flow runs one way: down, or left to right. A way back is one link around
  the outside, not a second flow.

**Order in the code.** Links and frames first, then boxes, then words: what
comes later is drawn on top.

A whole architecture, built from these rules: four tiers on one grid, two
tints with a legend, a frame, labelled links and one shared run.

```html
<svg viewBox="0 0 760 451" width="760" role="img" aria-label="A shop's request path">
  <path class="arr" d="M300 66 V115"/>
  <path class="arr" d="M460 66 V115"/>
  <path class="arr" d="M300 168 V186 H140 V241"/>
  <path class="arr" d="M380 168 V241"/>
  <path class="arr" d="M460 168 V186 H620 V241"/>
  <path class="arr" d="M140 294 V353"/>
  <path class="arr" d="M380 294 V353"/>
  <path class="arr" d="M560 294 V328 H450 V353"/>
  <path class="arr" d="M620 294 V353"/>
  <rect class="frame" x="20" y="214" width="720" height="98" rx="12"/>

  <rect class="box" x="230" y="20" width="140" height="46" rx="8"/>
  <rect class="box" x="390" y="20" width="140" height="46" rx="8"/>
  <rect class="box" x="250" y="116" width="260" height="52" rx="8"/>
  <text class="th" x="300" y="47" text-anchor="middle">Web app</text>
  <text class="th" x="460" y="47" text-anchor="middle">Mobile app</text>
  <text class="th" x="380" y="139" text-anchor="middle">API gateway</text>
  <text class="ts" x="380" y="155" text-anchor="middle">routes, rate limits, tokens</text>

  <g class="c-blue">
    <rect x="50" y="242" width="180" height="52" rx="8"/>
    <rect x="290" y="242" width="180" height="52" rx="8"/>
    <rect x="530" y="242" width="180" height="52" rx="8"/>
    <text class="th" x="140" y="265" text-anchor="middle">Auth</text>
    <text class="ts" x="140" y="281" text-anchor="middle">sign-in, sessions</text>
    <text class="th" x="380" y="265" text-anchor="middle">Orders</text>
    <text class="ts" x="380" y="281" text-anchor="middle">cart, checkout</text>
    <text class="th" x="620" y="265" text-anchor="middle">Catalog</text>
    <text class="ts" x="620" y="281" text-anchor="middle">products, search</text>
  </g>
  <g class="c-teal">
    <rect x="60" y="354" width="160" height="46" rx="8"/>
    <rect x="290" y="354" width="180" height="46" rx="8"/>
    <rect x="540" y="354" width="160" height="46" rx="8"/>
    <text class="th" x="140" y="381" text-anchor="middle">Redis</text>
    <text class="th" x="380" y="381" text-anchor="middle">Postgres</text>
    <text class="th" x="620" y="381" text-anchor="middle">Search index</text>
  </g>

  <text class="ts" x="380" y="95" text-anchor="middle">HTTPS</text>
  <text class="ts" x="388" y="204">gRPC</text>
  <text class="ts" x="34" y="232">Services</text>
  <text class="ts" x="148" y="332">sessions</text>
  <text class="ts" x="388" y="332">SQL</text>
  <text class="ts" x="628" y="332">queries</text>

  <rect class="c-blue" x="20" y="423" width="12" height="12" rx="3"/>
  <text class="ts" x="38" y="433">service</text>
  <rect class="c-teal" x="96" y="423" width="12" height="12" rx="3"/>
  <text class="ts" x="114" y="433">data store</text>
</svg>
```

How its numbers came about: the widest tier holds three boxes of 180 with
gaps of 60, which is 660, so it starts at x 50 and its middles are 140, 380
and 620. The gateway and the stores are centred on those middles, and the two
clients stand either side of 380. The tiers' tops are y 20, 116, 242 and 354,
each 50 or more under the one above. The height is the legend's foot, 435,
plus 16.

A flow is the same craft in one line: steps as boxes of one size, left to
right, or downward when there are more than five. A decision is a box with a
question for its name and a label on each way out. Mark the start and each
end with `c-gray`, and the step that fails with `c-red`.

## A sketch or a comparison, in HTML

HTML lays itself out, so words wrap and boxes grow. Use it for what is made
of rows and columns of content, not of links.

- **Layout.** A grid or a flex row with `gap`. Write columns as
  `minmax(0, 1fr)`: a bare `1fr` lets long words push a column out of the
  visual. Give no width in points beyond a sketch's own frame.
- **A sketch of an interface** shows the whole screen or the whole panel, in
  one state, with the words and numbers it would really show: "Fix the
  flaky test", not "Item 1". Draw its frame as one plate with `overflow:
  hidden` and a radius, its bars and lists inside, and hold a small screen
  to its own width with `max-width`, centred. Show the state the answer is
  about: the row chosen, the switch on, the error under its field. A second
  state is a second frame beside the first, under a `ts` caption each.
- **A comparison** gives each option a card of the same build, so the eye
  reads across: the same rows in the same order, in the same words where the
  options agree. The one you recommend is `c-accent`, the others `box`. Say
  why in the answer, not in the card.
- **Type.** 13 px for content, `th` for names, `ts` for labels. Sentence
  case. No text under 11 px.
- Keep a table of many exact values out of the visual: a Markdown table in
  the answer reads and copies better.

```html
<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px">
  <div class="box" style="border-radius:10px;padding:12px 14px">
    <div class="th">Polling</div>
    <div class="ts" style="margin-bottom:8px">Ask every few seconds</div>
    <div style="display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 10px;font-size:12.5px">
      <span class="ts">Delay</span><span>up to the interval</span>
      <span class="ts">Server</span><span>nothing new</span>
      <span class="ts">Cost</span><span>a request per tick</span>
    </div>
  </div>
  <div class="c-accent" style="border-radius:10px;padding:12px 14px">
    <div class="th">Server-sent events</div>
    <div class="ts" style="margin-bottom:8px">One long response</div>
    <div style="display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 10px;font-size:12.5px">
      <span class="ts">Delay</span><span>none</span>
      <span class="ts">Server</span><span>one handler</span>
      <span class="ts">Cost</span><span>an open connection</span>
    </div>
  </div>
  <div class="box" style="border-radius:10px;padding:12px 14px">
    <div class="th">WebSocket</div>
    <div class="ts" style="margin-bottom:8px">Two-way channel</div>
    <div style="display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 10px;font-size:12.5px">
      <span class="ts">Delay</span><span>none</span>
      <span class="ts">Server</span><span>a new protocol</span>
      <span class="ts">Cost</span><span>an open connection</span>
    </div>
  </div>
</div>
```

The parts of a sketch, from the same kit: a frame, a bar, a list with one row
chosen, and a form.

```html
<div class="box" style="max-width:640px;margin:0 auto;border-radius:12px;overflow:hidden;background:var(--surface)">
  <div style="display:flex;padding:8px 12px;border-bottom:1px solid var(--line);background:var(--raised)">
    <b>Settings</b><span class="ts" style="margin-left:auto">⌘,</span>
  </div>
  <div style="display:grid;grid-template-columns:150px minmax(0,1fr)">
    <div style="padding:8px;border-right:1px solid var(--line)">
      <div style="padding:5px 8px">General</div>
      <div style="padding:5px 8px;border-radius:6px;background:var(--accent-wash);color:var(--accent)">Appearance</div>
      <div style="padding:5px 8px">Agents</div>
    </div>
    <div style="display:grid;grid-template-columns:110px minmax(0,1fr);gap:10px 12px;align-items:center;padding:12px 16px">
      <span class="ts">Theme</span>
      <span><span class="c-accent" style="border-radius:6px;padding:3px 10px">Noema</span> <span class="box" style="border-radius:6px;padding:3px 10px">Galaxy</span></span>
      <span class="ts">Chat text</span>
      <span>14 px <span class="ts">· medium width</span></span>
    </div>
  </div>
</div>
```

## A chart, in SVG

Nothing computes in a visual, so you work out each mark's place: a bar's
length is its value over the largest value, times the room you gave the bars.

- Level bars for named things, so the names read straight: names right-aligned
  at the bars' start, each value in `ts` at its bar's end. No axis of
  numbers is needed then.
- Order the bars by value unless the names have an order of their own.
- One neutral tint, `c-gray`, and `c-accent` for the bar the answer is
  about.
- Say the unit once, in a `ts` line above.
- For a trend over time, a `<polyline>` with `fill="none"` and
  `stroke="var(--accent)"`, with the first and last values labelled.
- Past a dozen values, or where exact numbers matter, use a Markdown table.

```html
<svg viewBox="0 0 760 186" width="760" role="img" aria-label="Where a build's 97 seconds go">
  <text class="ts" x="150" y="18">Seconds of a 97 s build, by step</text>
  <line x1="150" y1="28" x2="150" y2="172" stroke="var(--edge)"/>
  <text class="t" x="140" y="53" text-anchor="end">Compile</text>
  <rect class="c-accent" x="150" y="38" width="480" height="22" rx="4"/>
  <text class="ts" x="638" y="53">48</text>
  <text class="t" x="140" y="89" text-anchor="end">Test</text>
  <rect class="c-gray" x="150" y="74" width="310" height="22" rx="4"/>
  <text class="ts" x="468" y="89">31</text>
  <text class="t" x="140" y="125" text-anchor="end">Package</text>
  <rect class="c-gray" x="150" y="110" width="120" height="22" rx="4"/>
  <text class="ts" x="278" y="125">12</text>
  <text class="t" x="140" y="161" text-anchor="end">Lint</text>
  <rect class="c-gray" x="150" y="146" width="60" height="22" rx="4"/>
  <text class="ts" x="218" y="161">6</text>
</svg>
```

## Before you send it

Read your code once against this list. Each line is a fault that has spoiled
a visual before.

1. **Whole.** Every part and link of your inventory is there, and nothing is
   left for a second visual.
2. **Fits.** In an SVG, every x lies between 10 and 750, and the `viewBox`'s
   height is the lowest y plus 16. Words anchored at their end don't run off
   the left.
3. **Words fit their boxes.** For each box, its longest line times 7.5, or 6
   for `ts`, plus 24, is no more than its width.
4. **Nothing overlaps.** No two boxes in a row meet: each x plus its width
   is at least 20 short of the next x. No label sits on a link, a box, a
   frame's edge or another label.
5. **Links run clear.** Each starts and ends on an edge, turns at right
   angles, crosses no box and no words, and points the way the flow goes.
   Every `<path>` that is a link has the class `arr` or `fill="none"`: a
   path is filled in otherwise.
6. **Aligned.** Boxes of a kind share a size, rows share a y, and columns a
   middle.
7. **Colours mean something,** come from the kit, and have a legend.
8. **Plain.** Sentence case, no emoji, no shadows or gradients, and no title
   inside the visual.

## After it is drawn

The tool answers "Drawn in the chat", and the visual stands in the transcript
where you called it. Then:

- Write your answer around it. Say in a sentence what it shows, then what
  the boxes could not hold: what each part does, why it is so, what to do
  next. Don't list again what the picture already says.
- If you find a fault after sending, draw the whole visual again, once, and
  tell the person which one stands. A patch or a note saying what is wrong
  with the first one helps nobody.
