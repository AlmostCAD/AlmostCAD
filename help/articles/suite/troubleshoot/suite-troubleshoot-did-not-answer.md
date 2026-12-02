---
program: suite
area: Troubleshooting
kind: troubleshoot
keywords: [did not answer, not answering, no answer, still starting, commands are not listed, timed out, program frozen, not responding, port, unavailable, lm studio did not answer, ask ai]
related: [suite-ctrl-k, suite-troubleshoot-cam-start, suite-troubleshoot-ai-control, suite-troubleshoot-page-stopped]
order: 50
---
# A program says it "did not answer"

"Did not answer" means one part of the suite asked another a question and heard nothing back in time. The words around it tell you which.

## In the command search: "(Program) did not answer (still starting): its commands are not listed"

You pressed {{key:Ctrl+K}} and the program under it had not finished starting, or is stuck.
1. Wait a few seconds. Press {{key:Ctrl+K}} again.
2. If it still says it, click the program's tab and see whether the program shows. If the page is blank or a message appears, see [A tab stopped unexpectedly](help:suite-troubleshoot-page-stopped).
3. Right-click the tab and choose **Reload** (every program but AlmostCAD).

The search still lets you switch programs and open recent files. Only that program's commands are missing. In brackets it may instead say "timeout" (the program took more than 3 seconds) or "gone" or "closed" (its page stopped or was closed).

## "AlmostCAM did not answer on port (number)" or "AlmostCAM did not answer in time"

The AlmostCAM engine is not up, or is busy. See [AlmostCAM will not start](help:suite-troubleshoot-cam-start). If a send is slow, wait: some jobs take a while.

## "AlmostCAD did not open it in 2 minutes" or "AlmostCAD is not ready"

You sent a takeoff from AlmostTakeoff to AlmostCAD TAKEOFF and AlmostCAD did not take it.
- "AlmostCAD did not start": AlmostCAD's tab could not open. Open it from Home, wait for it, and send again.
- "AlmostCAD is not ready (its tab is closed or reloading)": wait until its tab shows.
- "AlmostCAD did not open it in 2 minutes": it was busy. Check it is not waiting on a window, then send again. You come back to AlmostTakeoff's tab, where it says why.

## "AlmostCAM did not answer" from AlmostTakeoff

**To AlmostCAM** could not reach AlmostCAM. The job file (a .json) is saved beside the drawing set, or in your Documents folder if it cannot be saved there, so you can import it in AlmostCAM later. Start AlmostCAM first, then send again.

## "The AI server did not answer" or "LM Studio did not answer"

This is in AlmostTakeoff's **Ask AI**. The AI on this PC is not running. Start its server (in LM Studio, the Developer tab) with a vision model loaded, then press Ask again. Ask AI is optional and not in the web version.

## "AlmostCAD did not answer in time" (Claude)

Claude's call to AlmostCAD took too long. See [Claude is not connecting](help:suite-troubleshoot-ai-control).

## What to try first, always

1. Wait ten seconds. Programs that were busy answer.
2. Look at the tab: is a dialog or window waiting for you?
3. Reload the tab from its right-click menu.
4. Closing a tab with unsaved work asks you to Save first, so you do not lose it. If it will not close, see [Recovery copies](help:suite-recovery).
