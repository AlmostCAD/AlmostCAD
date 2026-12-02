---
program: jductcam
area: Jobs
kind: guide
commands: []
keywords: [save job, open job, file menu, file import, job file, autosave, restore, previous session, recent, delete job, backup, damaged, favourites, favorites, remnants, session, local storage, browser storage, jdjob, hub, last job, presets, recovered]
related: [cam-job-from-takeoff, cam-open-from-hub, cam-presets, cam-generate-job, cam-nest-extras]
order: 110
summary: How AlmostCAM saves and opens jobs, restores a lost session, and what each kind of memory (jobs, remnants, favourites, presets) is kept in.
---
# Saving and opening jobs

AlmostCAM keeps a job under a name in a **job file**, apart from the cut files that GENERATE JOB writes. The job file holds your items, the nest layout and the job settings. Saved jobs are never kept in the `out` folder.

## The FILE menu

The **FILE** menu is at the left of the job bar. It shows the job name, with a dot when there are unsaved changes.

| Choice | What it does |
| --- | --- |
| NEW JOB | Starts an empty job. |
| OPEN… | Opens the **OPEN A JOB** window. Pick a job and press **OPEN**. **DELETE** moves it to a deleted folder. The window says where saved jobs live and has **OPEN FOLDER**. |
| SAVE ({{key:Ctrl+S}}) | Saves under the job's name. The first time it asks for a name. |
| SAVE AS… ({{key:Ctrl+Shift+S}}) | Saves under a new name. |
| IMPORT JOB FILE… | Brings in a job from another file: a saved job, a job from the takeoff, or an engine job. It cuts nothing. |
| IMPORT TAKEOFF TABLE (CSV / EXCEL / PASTE)… | Brings in a table of duct sizes. See [Getting started](help:cam-getting-started). |
| RECENT | The last five saved jobs, or "No saved jobs yet". |

The **SAVE JOB** window says: "Give the job a name. It is kept in a job file you can open again, copy or send to someone." Saving again with the same name replaces the job. The old copy is kept as a backup.

## Messages you may see

- `Saved "name"` with the time, after a save. `Opened "name" - N items`, after an open. `New job` after NEW JOB.
- **UNSAVED CHANGES**: you asked to open or start another job while this one has changes. Choose **SAVE**, **DISCARD CHANGES** or **CANCEL**.
- **THIS JOB FILE IS DAMAGED**: the file cannot be read. Press **OPEN THE BACKUP** to open the last good copy.
- **DELETE "name"?** with **DELETE JOB**: the job moves to a deleted folder inside the jobs folder. It is not erased.

## The autosave

AlmostCAM writes one rolling autosave about a second after each change. If the program closes before you save, the next start shows a bar: "Previous session found from <date and time> — N items, job X." Press **RESTORE** to bring it back or **DISMISS** to leave it. Dismissing asks **DISCARD THE SAVED JOB?** with **KEEP IT** and **DISCARD IT**. If you start editing while the bar is up, the old session is saved as a job named "Recovered" with the date and time, so nothing is lost.

If the autosave cannot be written, a message starting "Not autosaved" tells you. Save the job by hand.

## What lives where

| What | Where it is kept |
| --- | --- |
| Saved jobs and the autosave | The jobs folder on this PC |
| Remnants | The jobs folder on this PC. See [Fillers, oversize pieces and remnants](help:cam-nest-extras). |
| Shop standards and **presets** | The shop's standards file on this PC. See [Specification presets](help:cam-presets). |
| Cut files for each job | The `out` folder, one folder per job |
| **Favourites**, tile size, pane layout, first-run ticks | The browser that shows AlmostCAM |

Jobs, remnants and standards are on the PC, so the hub's AlmostCAM tab and a browser tab see the same ones. Favourites and the screen layout are in the browser.

> Warning: A favourite you star in Chrome is not in the hub's AlmostCAM, and the other way round. Each has its own browser storage. Clearing a browser's site data clears its favourites and layout. Your jobs are not affected.

## Steps: keep a job you can come back to

1. Enter the job.
2. Press {{key:Ctrl+S}} and give it a name.
3. To work on it later, use FILE > OPEN or pick it from RECENT.
4. To get the cut files, press **GENERATE JOB** again. Opening a job does not write files.

## Tips

- Saving is not GENERATE JOB. Saving keeps your entries. GENERATE JOB writes the cut programs.
- A job sent from AlmostTakeoff or AlmostCAD is saved for you, with " 2", " 3" and so on added when the name is taken. See [Jobs from AlmostTakeoff and TAKEOFF](help:cam-job-from-takeoff).
- A job opened from a file keeps its machine, stock and remnant choice.
