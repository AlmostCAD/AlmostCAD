---
program: suite
area: Troubleshooting
kind: troubleshoot
keywords: [tab stopped unexpectedly, program crashed, blank tab, white screen, reload, close the tab, page gone, renderer crashed, tab frozen, tab went blank]
related: [suite-hub, suite-recovery, suite-troubleshoot-crash-recovery, suite-troubleshoot-did-not-answer]
order: 70
---
# A tab stopped unexpectedly

Sometimes one program's page stops while the rest of the window is fine. The hub then shows a message: "The (program) tab stopped unexpectedly", with a **Reason**, and two buttons.

## What to do

1. Press **Reload**. The program starts again in its tab. For AlmostCAD the message adds "Reloading restores any autosaved work".
2. If a **RECOVER UNSAVED WORK** list appears, choose **Open Recovered** for each document you want back. See [Recovery copies](help:suite-recovery).
3. If it stops again right away, press **Close the tab**, then open the program again from Home.

The other programs are not affected. If AlmostPDF stops, AlmostCAD keeps running.

## About AlmostCAM

AlmostCAM is different. If its page stops, the hub reloads it by itself. If its engine stops, the tab says **AlmostCAM stopped** and gives a **Try Again** button. See [AlmostCAM will not start](help:suite-troubleshoot-cam-start).

## If the hub window itself goes blank

The hub reloads its own page by itself. Your programs' tabs are separate and keep their work.

## If it keeps happening

Note what you were doing and what the **Reason** said. The reason is a short word from the system, such as crashed, killed or oom (out of memory). If it says oom, or it happens on a very large file, try:
- Save and close other big documents.
- Close tabs you do not need. Programs keep working in the background, so they all use memory.
- Reload once, then open the file again.

See [A program is slow on a big drawing set](help:suite-troubleshoot-slow-sets) for more.
