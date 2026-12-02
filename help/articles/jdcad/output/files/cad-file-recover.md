---
program: jdcad
area: DESIGN
kind: command
commands: [file.recover]
keywords: [crash, lost work, unsaved, autosave, recovery, power loss, program closed, restore, wifi dropped]
related: [cad-guide-files-recovery, suite-recovery, cad-file-save]
order: 50
---
# Recover Unsaved Work…

Recover Unsaved Work… lists designs AlmostCAD closed before they were saved, so you can get them back.

## How to use it
1. Choose **File > Recover Unsaved Work…**. This list also opens by itself when the program starts, if it finds work a crash left.
2. For each design you see its name, when it was recovered and the file it was last saved to ("Never saved" if there was none).
3. Pick what to do with each one:

| Button | What it does |
| --- | --- |
| Open Recovered | Opens the recovered copy with the changes, in a tab of its own. It is unsaved until you save it. The list stays open for the other designs. |
| Open Last Saved | Opens the file as it was last saved, in a tab of its own. The recovered changes go. Grayed if the design was never saved or the file is gone. |
| Discard | Throws the recovered changes away. |
| Later | Closes the list and keeps the rest for next time. |

If there is nothing to recover you get "There is no unsaved work to recover".

## How the copies are made
While you work, AlmostCAD saves a recovery copy of each open design with unsaved changes (every tab). The copy is written once a minute when there is something new, and when the hub shows another tab. You can change the time with **Auto-save every** in Preferences: Off, 1, 2, 5 or 10 minutes. A clean save removes the copy. So does choosing Don't Save when closing.

## Tips
- After **Open Recovered**, save right away. The message says "... recovered: save it to keep it".
- A recovery copy is not a saved file. Save with a normal name as soon as you can.
- See [recovery after a crash](help:cad-guide-files-recovery) for the steps.

## Where it is
{{ui:File menu › Recover Unsaved Work…}}

{{show:file.recover}}
