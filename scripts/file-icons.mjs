#!/usr/bin/env node
// Writes `ui/file-icons`, the signs files are drawn with, from a checkout of
// Catppuccin's icons for VS Code, https://github.com/catppuccin/vscode-icons,
// which it reads as text: each icon a file's name can take, with its drawing
// in the theme's tints and the names and endings that take it, and the licence.
//
//   scripts/file-icons.mjs CHECKOUT

import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [from] = process.argv.slice(2);
if (!from) {
  console.error("usage: scripts/file-icons.mjs CHECKOUT");
  process.exit(2);
}
const to = join(import.meta.dirname, "../ui/file-icons");
const read = (path) => readFileSync(join(from, path), "utf8");

// Names upstream leaves to VS Code's table of languages, and a few it has no icon for.
const MORE = {
  bash: { endings: "bashrc bash_profile bash_aliases bash_login bash_logout profile zshrc zshenv zprofile zlogin zlogout zsh-theme", names: "pkgbuild apkbuild" },
  binary: { endings: "so dylib o a" },
  clojure: { endings: "edn" },
  cpp: { endings: "ipp tpp txx ixx cppm ccm cxxm" },
  diff: { endings: "diff rej" },
  git: { names: "commit_editmsg merge_msg git-rebase-todo" },
  groovy: { endings: "gvy jenkinsfile", names: "jenkinsfile" },
  handlebars: { endings: "handlebars" },
  html: { endings: "shtml xht" },
  javascript: { endings: "es6" },
  latex: { endings: "bbx cbx" },
  lock: { endings: "lock" },
  makefile: { endings: "mak" },
  markdown: { endings: "mkd mkdn mdown mdwn markdn" },
  php: { endings: "php4 php5" },
  python: { endings: "pyi pyw gyp gypi", names: "sconstruct sconscript" },
  r: { endings: "rprofile rhistory" },
  razor: { endings: "razor" },
  ruby: { endings: "gemspec podspec rake rbi ru", names: "rakefile brewfile podfile vagrantfile guardfile capfile berksfile dangerfile" },
  shader: { endings: "fx hlsli cginc" },
  yaml: { endings: "cff eyaml eyml" },
};

// The colours upstream draws in, each a tint the style sheet makes of the theme's own.
const TINTS = "rosewater flamingo pink mauve red maroon peach yellow green teal sky sapphire blue lavender".split(" ");
const tone = (name) => {
  if (name === "text") return "currentColor";
  if (name === "overlay1") return "var(--quiet)";
  if (!TINTS.includes(name)) throw new Error(`no tint for ${name}`);
  return `var(--tint-${name})`;
};

/** An icon's drawing without its frame, or nothing for one that names its parts: a file drawn twice would name them twice. */
function drawing(icon) {
  const whole = read(`icons/css-variables/${icon}.svg`);
  if (/\sid="/.test(whole)) return null;
  const inner = whole.replace(/^<svg[^>]*>|<\/svg>\s*$/g, "").replace(/\s+(?=<|\/>)|(?<=>)\s+/g, "");
  const drawn = inner.replace(/var\(--vscode-ctp-(\w+)\)/g, (_, name) => tone(name));
  if (/#[0-9a-f]{3}|url\(/i.test(drawn)) throw new Error(`${icon} is drawn in a colour of its own`);
  return drawn;
}

// Where two icons claim a name, the later has it, as in VS Code.
const claims = { names: new Map(), endings: new Map() };
for (const [, icon, block] of read("src/defaults/fileIcons.ts").matchAll(/^  '?([\w-]+)'?: \{\n(.*?)^  \},?$/gms)) {
  for (const [, key, items] of block.matchAll(/(fileNames|fileExtensions): \[(.*?)\]/gs)) {
    for (const [, item] of items.matchAll(/'([^']+)'/g)) claims[key === "fileNames" ? "names" : "endings"].set(item.toLowerCase(), icon);
  }
}
for (const [icon, more] of Object.entries(MORE)) {
  for (const [kind, items] of Object.entries(more)) {
    for (const item of items.split(" ")) {
      if (claims[kind].has(item)) throw new Error(`upstream gives ${item} to ${claims[kind].get(item)}`);
      claims[kind].set(item, icon);
    }
  }
}

const icons = { _file: { draw: drawing("_file"), names: [], endings: [] } };
for (const kind of ["names", "endings"]) {
  for (const [item, icon] of claims[kind]) (icons[icon] ??= { draw: drawing(icon), names: [], endings: [] })[kind].push(item);
}
const kept = Object.entries(icons).filter(([, icon]) => icon.draw).sort(([a], [b]) => (a < b ? -1 : 1));
const lines = kept.map(([name, icon]) => `    ${JSON.stringify(name)}: ${JSON.stringify(icon)}`);
const source = `catppuccin/vscode-icons ${JSON.parse(read("package.json")).version}`;
writeFileSync(join(to, "icons.json"), `{\n  "source": ${JSON.stringify(source)},\n  "icons": {\n${lines.join(",\n")}\n  }\n}\n`);
copyFileSync(join(from, "LICENSE"), join(to, "LICENSE"));
console.log(`${kept.length} icons from ${source}, for ${claims.names.size} names and ${claims.endings.size} endings`);
