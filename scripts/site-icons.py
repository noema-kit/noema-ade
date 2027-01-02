#!/usr/bin/env python3
"""Renews the icons the product page draws, in docs/site/index.html.

The page sketches the window with the app's own icons and the agents' logos,
kept in it as one set of symbols so that it asks nothing of another file. This
copies them again from ui/src/app/icons.ts, ui/index.html and the mark's two
masters: run it when an icon of the app changes, or when the page comes to use
one more.
Usage: site-icons.py"""
import pathlib
import re

root = pathlib.Path(__file__).resolve().parents[1]
page_path = root / "docs/site/index.html"
icons_ts = (root / "ui/src/app/icons.ts").read_text()
app_page = (root / "ui/index.html").read_text()

ICONS = dict(re.findall(r'^\s+(\w+): "([^"]+)",?$', icons_ts.split("export const ICONS = {")[1].split("};")[0], flags=re.M))
LOGOS = dict(re.findall(r'^\s+(claude|codex): "([^"]+)",?$', icons_ts, flags=re.M))
# Drawn in the app's page itself rather than in its list of icons.
EXTRA = {
    "boards": '<rect x="2" y="2.8" width="5.4" height="10.4" rx="1.6"/><rect x="9" y="2.8" width="5" height="4.4" rx="1.4"/><rect x="9" y="8.8" width="5" height="4.4" rx="1.4"/>',
    "sliders": '<path d="M2.5 5h7M12.5 5h1M2.5 11h1M6.5 11h7"/><circle cx="11" cy="5" r="1.5"/><circle cx="5" cy="11" r="1.5"/>',
    "graph": '<circle cx="4.5" cy="5" r="1.6"/><circle cx="11.5" cy="6.5" r="1.6"/><circle cx="7" cy="11.5" r="1.6"/><path d="M6 5.3l4 .9M10.6 7.8l-2.6 2.6M5 6.5l1.5 3.5"/>',
}
# Antigravity's mark is coloured artwork, which the app keeps in its page.
artwork = re.search(r'<svg class="artwork"[^>]*><defs>([\s\S]*?)</defs></svg>', app_page).group(1)

page = page_path.read_text()
# The icons the page names, and those only `site.js` draws.
used = set(re.findall(r'href="#i-(\w+)"', page)) | {"folder", "folderOpen", "add", "close", "graph", "check", "next"}
missing = used - set(ICONS) - set(EXTRA)
assert not missing, f"not an icon of the app: {sorted(missing)}"


def mark(name, master, view):
    """A symbol of the mark as its master draws it, less the file's comment and breaks."""
    drawing = re.sub(r"<!--[\s\S]*?-->", "", (root / "crates/noema-ade/icons" / master).read_text())
    shapes = re.sub(r">\s+<", "><", drawing.split(">", 1)[1].rsplit("</svg>", 1)[0].strip())
    return f'<symbol id="{name}" viewBox="{view}">{shapes}</symbol>'


# The mark without a macOS icon's margin, and its drawing for 32 pixels and below.
symbols = [mark("mark", "icon.svg", "100 100 824 824"), mark("mark-small", "icon-small.svg", "0 0 32 32")]
symbols += [f'<symbol id="i-{name}" viewBox="0 0 16 16">{EXTRA.get(name) or f"""<path d="{ICONS[name]}"/>"""}</symbol>' for name in sorted(used)]
symbols += [f'<symbol id="logo-{name}" viewBox="0 0 24 24"><path d="{path}"/></symbol>' for name, path in LOGOS.items()]
sprite = (
    "<!-- The app's own icons, from ui/src/app/icons.ts, and the agents' logos, from Simple Icons (CC0). -->\n"
    '  <svg class="sprite" aria-hidden="true" width="0" height="0"><defs>\n    '
    + "\n    ".join(symbols)
    + "\n    "
    + artwork
    + "\n  </defs></svg>"
)

renewed, count = re.subn(r"<!-- The app's own icons[\s\S]*?</defs></svg>", lambda _: sprite, page, count=1)
assert count, "the page has no set of icons to renew"
page_path.write_text(renewed)
print(f"{len(symbols)} symbols, {'renewed' if renewed != page else 'unchanged'}")
