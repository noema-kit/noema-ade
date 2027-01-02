/** How long ADE waits, in milliseconds. The tests shorten these and wait each one out. */
export const timing = {
  quiet: 3000, // Without output before an open session counts as quiet.
  linger: 2000, // A pane whose process ends sooner stays up, so what it printed can be read.
  settle: 5000, // A new pane spends drawing itself before its output counts as news.
  grace: 2500, // A shell has to start the agent it was told to run again, before its tab is the shell's.
  side: 2500, // Between the side panel's looks while it shows.
  chat: 1500, // Between a chat's looks at a record that may have grown.
  click: 220, // A click on a session's row waits, in case it is the first of a double click.
  rest: 150, // Without a change before what a pinch or a resize stretched is drawn at its new size.
};
