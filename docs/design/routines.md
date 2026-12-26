# Routines

A routine gives an agent a prompt on a schedule, as the scheduled tasks of Claude's and Codex's desktop apps do. A routine has one session of its agent, a chat in the routine's domain: the first run starts it, and each later run wakes it and goes on in it, so its work sits with the rest, and the agent keeps the session as it keeps any other. [Architecture › Routines](../architecture/routines.md) says how ADE runs them.

## Making one

- **Scheduled.** The list's Scheduled part shows every routine with when it next runs, and its mark tells how the last run went: at work, waiting for you, done, failed or skipped. Its + and ⌥⌘N make a routine; a click opens one, and a right click runs, pauses, edits or deletes it.
- **The sheet.** A name, the agent, the domain and the folder, the prompt, and when it runs. Run now, Pause or Resume, and Delete sit at its foot, and its runs are listed above them, the latest first. Deleting a routine keeps its sessions; deleting its domain deletes it.
- **Folder and prompt.** The folder's button chooses it in the system's panel, as every folder field on this Mac does. The prompt's button loads a file's text into it; a skill's `SKILL.md` is named instead, with where it is, so any agent reads the skill as it stands at each run.
- **When it runs.** Manually, only when asked; Hourly, every one to twelve hours at a minute, on the days chosen; Daily, at a time on the days chosen; Monthly, on a day at a time; or Cron, five fields of `cron` in local time, which starts from the choices made and gives them back when they can say it. Under the choices the core says the schedule in words and when it next runs, or what is wrong with it.
- **The command line.** `noema-ade routine add`, `list`, `show`, `run`, `pause`, `resume` and `remove`. `run` asks ADE to run the routine, which it does within a minute while it is open.

## Runs

- **While ADE is open.** ADE looks when it starts and once a minute. A run starts its agent with no tab, tells it the prompt, and follows it until its turn ends, when the agent stops.
- **One session.** A run goes on in the session of the last one. The first starts it, in the routine's folder and the mode new sessions take, and so does a run after that session is gone or the routine was given another agent or folder. Given another domain, the routine takes its session along.
- **Open already.** With the session open as a chat, the run's prompt goes there and the tab keeps the agent. With it open in a terminal, the run waits until that closes, and Run now says so. While a run works in the session, it opens as a chat only.
- **Missed times.** A time missed while ADE was closed or the Mac slept runs once when ADE next looks, if it was within the last week. Only the latest missed time runs. A routine saved, changed or resumed counts from then, so nothing missed before it runs.
- **Marked as the routine's.** A session a run started has a clock after its title wherever it is listed, its routine named on hover, so it stands apart from sessions you started yourself.
- **One at a time.** While a routine's last run still goes, the next time is skipped, and the run says so.
- **Waiting for you.** An agent that asks is left to its keeper, which keeps it waiting. Opened from the sheet or the list, the run takes a tab, where the question stands, and goes on there once answered. While ADE is away, the system tells of a run that waits or failed, as it tells of sessions.
- **Outcome.** A run notes the start of the agent's last reply, or why it failed. One that ended where ADE did not follow it, as after ADE quit or its tab closed, says it ended.

## Later

- Running while ADE is closed, through a LaunchAgent
- A permission mode, model and effort for each routine
- A new worktree for each run, and runs on hosts
- A check before each run that can skip it, and keeping the Mac awake for one
