# Preview: run a project's server and look at its page

## Look at a page

`page URL` takes a screenshot of a page served on this Mac, in a browser the
person doesn't see, and gives it to you as a picture; as a command it saves
the PNG and prints its path. After you change a page, look at it before
saying it works, and fix what looks wrong. `show` with `url` is for the
person; `page` is for you.

- The screenshot is the top 1280×800 of the page. `width` draws it in a
  narrower window, as 390 for a phone: look at both when the layout changes
  with the width. `height` takes a taller one for what lies below, and
  `text` gives the page's text instead, to check wording.
- A page that follows the system's colours has two faces: look at it again
  with `dark`.
- Only pages on this Mac are drawn, as `localhost:3000/login`. If nothing
  serves the port, the answer says so: start the server first.

## Run a server

The servers a project can run are named in `.claude/launch.json`, which ADE
reads for every agent. `preview_list` lists them with their ports and whether
each runs.

1. `preview_start NAME` runs the server in a background pane and waits up to a
   minute for its port. The answer gives the page's full URL and shows the
   page in your panel. Look at it with `page`.
2. If the answer says nothing serves the port, or the page is wrong, read
   `preview_logs NAME` before guessing. The cause is usually printed there: a
   missing variable, a port in use or a crash.
3. After changing the server's code, `preview_stop NAME`, then start it again,
   unless the server reloads by itself.

Start servers this way rather than in your own shell. Your shell would block,
and the person would neither see the server nor be able to stop it. Stop the
servers you started once the person no longer needs them, and no others.

You are done when `page` shows the page as you meant it and the start's answer
said the page is shown, or marked for the person. Say which.

## Name a server

A project with a dev server and no entry for it gets one in
`.claude/launch.json` at its root, which Claude's desktop app reads too:

```json
{
  "version": "0.0.1",
  "configurations": [
    { "name": "site", "runtimeExecutable": "npm", "runtimeArgs": ["run", "dev"], "port": 5173 }
  ]
}
```

- `name` is what the preview tools take. `runtimeExecutable` with
  `runtimeArgs` is the command; `program` with `args` runs a script with
  `node` instead.
- `port` is where the server listens, 3000 without one. `url` names the page
  to show when it is not `localhost:PORT`.
- `cwd` is the folder to run in, from the project's root, and `env` the
  variables to set.

The file is the project's, so tell the person you added the entry.
