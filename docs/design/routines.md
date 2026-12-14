# Routines

A routine gives an agent a prompt on a schedule, as the scheduled tasks of Claude's and Codex's desktop apps do. Each run is a new session of the routine's agent, started as a chat in the routine's domain, so its work sits with the rest, and the agent keeps the session as it keeps any other. [Architecture › Routines](../architecture/routines.md) says how ADE runs them.

## Making one

- **Scheduled.** The list's Scheduled part shows every routine with when it next runs, and its mark tells how the last run went: at work, waiting for you, done, failed or skipped. Its + and ⌥⌘N make a routine; a click opens one, and a right click runs, pauses, edits or deletes it.
- **The sheet.** A name, the agent, the domain and the folder, the prompt, and when it runs: when asked, hourly at a minute, daily, on weekdays or weekly at a time, or five fields of `cron` in local time. It says when the routine next runs and lists its runs, the latest first. Run now, Pause or Resume, and Delete sit at its foot. Deleting a routine keeps its sessions; deleting its domain deletes it.
- **The command line.** `noema-ade routine add`, `list`, `show`, `run`, `pause`, `resume` and `remove`. `run` asks ADE to run the routine, which it does within a minute while it is open.

## Runs

- **While ADE is open.** ADE looks when it starts and once a minute. A run starts its agent with no tab, in the routine's folder and the mode new sessions take, tells it the prompt, and follows it until its turn ends, when the agent stops.
- **Missed times.** A time missed while ADE was closed or the Mac slept runs once when ADE next looks, if it was within the last week. Only the latest missed time runs. A routine saved, changed or resumed counts from then, so nothing missed before it runs.
- **One at a time.** While a routine's last run still goes, the next time is skipped, and the run says so.
- **Waiting for you.** An agent that asks is left to its keeper, which keeps it waiting. Opened from the sheet, the run takes a tab, where the question stands. While ADE is away, the system tells of a run that waits or failed, as it tells of sessions.
- **Outcome.** A run notes the start of the agent's last reply, or why it failed. One that ended where ADE did not follow it, after ADE quit or in a tab, says it ended.

## Later

- Running while ADE is closed, through a LaunchAgent
- A permission mode, model and effort for each routine
- A new worktree for each run, and runs on hosts
- A check before each run that can skip it, and keeping the Mac awake for one
- Continuing one session instead of starting a new one
