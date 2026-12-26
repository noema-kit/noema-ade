# Routines

How ADE runs [routines](../design/routines.md): the records, the look it takes each minute, and how a run is followed.

## Records

Two tables in the [store](store.md). A routine goes with its domain, and its runs with it; their sessions stay with their agents and their domains. Each routine keeps its last 100 runs.

| Table | Columns |
| --- | --- |
| `routine` | `id`, `name`, `agent`, `acp`, `domain`, `folder`, `prompt`, `schedule`, `paused`, `since`, `asked` |
| `run` | `id`, `routine`, `due`, `started`, `ended`, `agent`, `session`, `keeper`, `outcome`, `note`, one for each routine and `due` |

- `schedule` is five fields of `cron` in local time, or empty for a routine that runs only when asked. `routine::schedule` reads it: lists, ranges, steps, month and weekday names, `@daily` and its like, and a day that matches either the day of the month or the weekday when both are given, as `cron` has it. It walks whole minutes, an hour at a time through hours that do not run, so a day that changes to or from summer time is read as the clock shows it.
- `since` is when the routine was saved or resumed, and `asked` when Run now asked for a run that has not started.
- A run's `outcome` is `running`, `asks`, `done`, `failed`, `skipped` or `left`. A Codex session's run takes the ID Codex chose, as its assignments do.

## Each minute

`Ade::schedule` starts a thread that calls `Ade::run_due` at once and just past each minute. The desktop window and `noema-ade serve` start it; Run now, a map request, calls `run_due` before it answers. One look runs at a time, and each:

1. Settles the runs nothing follows: a running or waiting run whose keeper no longer runs, as after ADE quit, ends as `left`.
2. Takes each routine's due time, `Routine::due`: when it was asked for; else, unless it is paused, the latest time of its schedule after `since` and after the last run's due time, and within `CATCH_UP`, a week.
3. Records a run due then. A run recorded for that time already, as another ADE on the same store may have, is left to it. While the routine's last run still goes, the new one is recorded as skipped.
4. Finds the session it goes on in, `Ade::continued`: that of the routine's last run that had one, while its agent still lists it and the routine kept its agent and folder. Then, by where that session is open here:

| The session | The run |
| --- | --- |
| In no pane | Its agent resumes it as a chat, in a pane no tab shows, and the prompt is sent as the composer sends one |
| None yet | The same, in a new chat, as `pane::Request::Start` starts one |
| A chat in a tab | The prompt is sent to that chat, and the run is joined to its pane |
| In a terminal | Nothing is recorded, so the run stays due and the next look tries again |

`Ade::running` tells which pane runs which session. Another ADE on the same store is not asked.

## Following a run

A thread for each run reads its pane through `Ade::pane`, as a tab's chat does, so the session takes the ID and title its agent tells. It notes the start of each reply the agent makes, and stops at the first of:

| What comes | Outcome | Then |
| --- | --- | --- |
| A turn's end | `done`, or `failed` for a failed turn | The pane closes and the agent stops |
| An ask | `asks` | The pane is let go: its keeper keeps the agent waiting, and the session stays started until its agent stores it |
| The agent's end | `failed`, with what it said | The pane closes |
| No pane | None yet | A tab took the agent from its keeper, and the run is joined to the tab's pane |

A run that waits opens in a tab with `pane::Request::Open { chat, keeper }`, as a tab kept from the last run does, wherever its session is opened from, so the tab takes the agent from its keeper. Any other run opens as its session's chat, which finds the run's keeper if it is at work.

A tab reads its own chat, so a run joined to its pane, `Joined`, is followed from those reads: `Ade::overhear` passes each of the tab's events by the run, which waits, goes on and ends as above, and leaves the agent to the tab. A tab that closes first ends the run as `left`. A prompt sent while the chat was mid-turn may be marked done at the end of the turn under way.

## Interface

`app/routines.ts` draws the list's Scheduled part and the routine's sheet, and sends `save_routine`, `run_routine`, `pause_routine` and `remove_routine` down the `map` route. The sheet's choices make the schedule text, and read it back when they can say it. The `schedule` route answers `routine::Preview` for any text: `Schedule::said`, the schedule in words, and its next time, or why it cannot be read. Each routine in a snapshot carries the same words. The prompt's button chooses a file through the `files` route's `choose` and reads it through `read`, unless it is a skill's `SKILL.md`. Each snapshot carries the routines with their next times and latest runs, which the page asks for every 15 seconds while there are routines. A run that newly waits or failed is told to the system while ADE is away.
