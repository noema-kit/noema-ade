# Visuals: draw in the chat

`visual` draws HTML and CSS, or SVG, in the chat where the person reads your
answer: a sketch of an interface, an architecture, a flow, a comparison, a
chart. Use it when the person asks to design or compare something with a
layout or a structure, rather than an ASCII drawing. Then explain it in
words: the visual shows, your answer says what it means. A terminal shows no
visual, so there your answer says it all.

## Rules

- Colour it with the chat's own `var(--ink)`, `var(--muted)`, `var(--line)`,
  `var(--surface)`, `var(--raised)`, `var(--accent)`, `var(--ready)` and
  `var(--danger)`, so it suits the person's theme, light or dark. Give no
  fixed colours except inside a mock of another product's screen.
- Give it a width of at most 100%, and an SVG a `viewBox`. The chat is as
  wide as a column of text: lay out for about 640 points.
- Scripts, handlers, frames and outside addresses are taken out, so draw
  everything inline: no fonts, images or libraries from elsewhere.
- Keep it small and plain: one idea a visual, labels of a few words, text no
  smaller than 12 points. Two visuals beat one crowded one.
- Give it a `title` of a few words.

## Shapes that work

A flow or an architecture, as SVG: boxes with a `var(--line)` stroke and a
`var(--surface)` fill, text in `var(--ink)`, arrows in `var(--muted)`, the
one part the answer is about in `var(--accent)`.

```html
<svg viewBox="0 0 520 80" style="width:100%;max-width:520px;font:13px system-ui">
  <g fill="var(--surface)" stroke="var(--line)">
    <rect x="1" y="20" width="140" height="40" rx="6"/>
    <rect x="190" y="20" width="140" height="40" rx="6" stroke="var(--accent)"/>
    <rect x="379" y="20" width="140" height="40" rx="6"/>
  </g>
  <g fill="var(--ink)" text-anchor="middle">
    <text x="71" y="45">Agent</text><text x="260" y="45">noema-ade mcp</text><text x="449" y="45">Window</text>
  </g>
  <path d="M141 40h49M330 40h49" stroke="var(--muted)"/>
</svg>
```

A comparison or a sketch of an interface, as HTML: a grid of plain boxes.

```html
<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font:13px system-ui;color:var(--ink)">
  <div style="border:1px solid var(--line);border-radius:6px;padding:10px;background:var(--surface)">
    <b>Tabs</b><div style="color:var(--muted)">One pane, many sessions</div>
  </div>
  <div style="border:1px solid var(--accent);border-radius:6px;padding:10px;background:var(--surface)">
    <b>Splits</b><div style="color:var(--muted)">Sessions side by side</div>
  </div>
</div>
```
