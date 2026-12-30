import { globSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import { defineConfig, type Plugin } from "vite";

const PDFJS = "node_modules/pdfjs-dist";
/**
 * What PDF.js reads beside a PDF: letters' maps and typefaces for one that
 * leaves them out, colour profiles, decoders of its pictures, and the signs
 * of its notes. The decoders come without the one that runs a PDF's scripts,
 * and each folder with its licences.
 */
const PDF_DATA = [
  ...globSync(`${PDFJS}/{cmaps,standard_fonts,iccs}/*`),
  ...globSync(`${PDFJS}/wasm/*`).filter((file) => !/quickjs|nowasm/i.test(file)),
  ...globSync(`${PDFJS}/legacy/web/images/annotation-*.svg`),
].map((file) => [`pdfjs/${relative(PDFJS, file).replace("legacy/web/", "")}`, file]);

/**
 * Files that reach the page as written, at the addresses `index.html`,
 * `boot.js` and `pdf-file.ts` name. The style sheets are xterm.js's, from its
 * package, and each theme's, with the pictures it draws on: the page links
 * them in order, so ADE's own sheet follows xterm.js's and a theme's follows
 * both. The licences are xterm.js's and PDF.js's, whose notices the built
 * script no longer carries, and that of the files' signs.
 */
function kept(): Plugin {
  return {
    name: "ade-kept",
    generateBundle() {
      const files = [
        ["xterm.css", "node_modules/@xterm/xterm/css/xterm.css"],
        ...globSync("themes/*/*.{css,svg}").map((file) => [file, file]),
        ...globSync("node_modules/@xterm/*/LICENSE").map((file) => [`licenses/${file.split("/")[2].replace(/^addon/, "xterm-addon")}.txt`, file]),
        ["licenses/pdfjs.txt", `${PDFJS}/LICENSE`],
        ["licenses/catppuccin-icons.txt", "file-icons/LICENSE"],
        ...PDF_DATA,
      ];
      for (const [fileName, from] of files) this.emitFile({ type: "asset", fileName, source: readFileSync(from) });
    },
  };
}

export default defineConfig({
  plugins: [kept()],
  build: {
    // The window's page, and the one a paired phone is given.
    rolldownOptions: { input: ["index.html", "phone.html"] },
    target: "esnext", // The page runs as written, in the system's WebKit or a current browser.
    modulePreload: { polyfill: false },
    // xterm.js is most of one chunk, and Mermaid's layout engine another that loads with a diagram; both come from the app itself.
    chunkSizeWarningLimit: 1600,
  },
});
