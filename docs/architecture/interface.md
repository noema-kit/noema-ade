# Interface

What the page keeps and how it draws. [Interface files](README.md#interface-files) lists the files, and [Design › Window](../design/window.md) says what a person sees.

## The page

- **Local storage** holds only choices about the window, such as panel widths, folded domains, the order of the list's parts with those taken out, and General's choices and the chat's text size, with what each agent last told a chat of its commands and settings. The panes to reopen, the appearance and the shortcuts go to the [store](store.md), so they follow the store and not the web view.
- **Session rows** out of sight are not laid out, and the browser knows a row's height only while the row stays in its list. A redraw therefore keeps every row that shows the same and makes only the others, or the rows above a reader would shrink to a guess and the list would slide under them.
- **Look.** The appearance comes in the snapshot and is changed by a request, like everything else. `theme.ts` loads the theme's style sheet and takes its painter, sets the mode and typefaces on the page, and restyles the map and every terminal. `boot.js` runs before the page is drawn and puts on the last run's look from local storage, so the window does not flash the default.
- **Tooltips.** In the desktop window WebKit shows an element's title late and far from the pointer, so `tip.ts` shows titles on a card of its own. A title leaves its element only while the card stands in for it, so code that reads titles still finds them.
- **Showing.** WebKit styles every element of a part again each time it shows or moves, which tabs and views do all the time. So a chat fills in a reply only as the reader nears it, as [Chat › The page](chat.md#the-page) tells, and a group keeps its box while only its tabs change. Keeping hidden parts laid out, moved out of view, made switching faster still, but held about 70 MB more, and every style sheet a new terminal adds then restyled them too.
- **Motion.** Only opacity and transforms animate, which the compositor draws without laying anything out again. A sheet only fades: while a transform is in effect on an element, its fixed descendants are laid out in it rather than in the window, and a menu opened then would land inside the sheet.
- **Endless motion.** In the desktop window on macOS 26, WebKit can leave an endless CSS animation, such as the turn's stirring mark, unshown for seconds while the page itself draws on time, so the mark jumps whenever something else is drawn. `motion.ts` pauses every endless animation and sets where it stands on each of the page's frames, which WebKit shows ([WebKit bug 229403](https://bugs.webkit.org/show_bug.cgi?id=229403)). The keyframes stay in the style sheet; animations that end on their own are left to WebKit, and the loop stops while nothing endless runs.
- **Title bar.** The window's title bar is an overlay, with its buttons centred on the page's top row. The page marks the regions that drag and zoom the window. One capability file grants it those two calls, zooming the page, and the app's version, for Settings. The macOS menu bar is Tauri's own less Close Window, whose ⌘W would close the only window and every session with it; the page takes ⌘W to close a pane.

## Map drawing

The map is one canvas, because a pan or a zoom repaints every domain on every frame.

- **View and painter.** `map.ts` owns the view, its motion, hit testing, names and counts. The theme's painter draws the backdrop, links and domains. [Themes](../themes.md#the-painter) gives the interface.
- **A frame only when something changed.** A still map costs nothing. A painter that prepares something slow, as Galaxy's gas, does it between frames and asks for frames only while it fades in.
- **Sharp on any screen.** The canvas is sized again when the window moves to a screen of another pixel ratio, which leaves its size alone.
- **Hit testing is arithmetic.** The domain under the pointer is the nearest one within reach. No element stands for one.
