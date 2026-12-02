---
program: suite
area: Settings and updates
kind: guide
keywords: [crash, recover unsaved work, autosave, lost work, unsaved, power cut, recovery copy, open recovered, open last saved, discard, later, auto-save every]
related: [suite-troubleshoot-crash-recovery, suite-preferences, suite-hub, suite-web-version, vec-recovery]
order: 20
---
# Recovery copies

While you work, each program keeps a copy of every document that has unsaved changes. If the program or the PC stops before you save, the copy is there when you start again.

## What gets copied

| Program | What is kept | How often |
| --- | --- | --- |
| AlmostCAD | A copy of each design with unsaved changes | Every minute by default. Change it in Preferences > Graphics > **Auto-save every** (Off, 1, 2, 5 or 10 minutes). |
| AlmostPDF | A copy of each PDF with unsaved changes | Every 60 seconds |
| AlmostTakeoff | The set, your review of it, and where you were | Every 60 seconds |
| AlmostVector | A copy of each drawing that has unsaved changes | Every 5 minutes by default. Change it in Edit > Preferences… > **Autosave every (minutes)** (0 turns it off). |

A copy is written only when something new has changed. It is also written the moment you switch to another tab. AlmostVector keeps its own list of recovered drawings, below.

A clean save takes the copy away. So does closing with **Don't Save**. That means what is found at the next start is work the program lost, not work you chose to leave.

Your saved file is never touched. The copy is a separate file in the program's own folder.

## Getting your work back

When a program starts and finds copies, it shows **RECOVER UNSAVED WORK**. There is a row for each document, with its name, when it was recovered, and the file it was last saved to ("Never saved" if it was not).

| Button | What it does |
| --- | --- |
| **Open Recovered** | Opens the recovered copy. It is marked unsaved and saves back to its old file. Save it to keep the recovered work. In AlmostCAD each recovered design opens in a tab of its own. |
| **Open Last Saved** | Opens the file as you last saved it. The recovered changes are thrown away. Grayed when the document was never saved or its file is gone. |
| **Discard** | Throws the recovered changes away. |
| **Later** (at the bottom) | Leaves them for next time. |

In AlmostCAD you can bring the list back at any time with File > **Recover Unsaved Work…**. If there is nothing, it says "There is no unsaved work to recover".

### AlmostVector

When AlmostVector starts and finds a copy, it asks in its own box, headed **Recover unsaved work**, with **Recover** and **Discard**. Closing the box keeps the copy for next time. See [Recovering unsaved work](help:vec-recovery).

> Tip: If you are not sure which to pick, press **Open Recovered**, look at it, then use Save As to put it under a new name. The old file stays as it was.

## Things to know

- A recovered copy of a document that another running program is still keeping up to date is not offered. Only copies whose program has stopped are.
- Recovery copies are kept on this PC, in each program's own folder. In the web version they are kept by the browser. See [The web version](help:suite-web-version).
- Turning Auto-save to Off in AlmostCAD stops its timer. It still writes a copy when you switch tabs.

If you do not see the recovery list after a crash, see [Recovering after a crash](help:suite-troubleshoot-crash-recovery).
