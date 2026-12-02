---
program: suite
area: Troubleshooting
kind: troubleshoot
keywords: [crash, program closed, lost my work, power cut, recover, autosave, recovery list did not appear, no unsaved work to recover, recover unsaved work, restore, froze, killed, task manager]
related: [suite-recovery, suite-troubleshoot-page-stopped, suite-preferences, suite-web-version, vec-recovery]
order: 60
---
# Recovering after a crash

AlmostCAD, AlmostPDF, AlmostVector or AlmostTakeoff closed on you, or the PC lost power, before you saved. Your work may still be there.

## Do this first

1. **Start the program again.** If a copy was kept, **RECOVER UNSAVED WORK** shows by itself, with a row for each document.
2. For each row, choose:
   - **Open Recovered** to get the work back. It opens marked unsaved (in AlmostCAD, in a tab of its own). Press {{key:Ctrl+S}} to keep it.
   - **Open Last Saved** for the file as it was when you last saved.
   - **Discard** only if you are sure you do not need it.
   - **Later** if you are not sure. The copies stay for next time.
3. **Save the recovered document under a new name** (File > Save As…) if you want to keep the older saved file too.

## The list did not appear

- **AlmostCAD**: choose File > **Recover Unsaved Work…**. If it says "There is no unsaved work to recover", no copy was kept.
- **Another program**: AlmostPDF and AlmostTakeoff show the list when they start. If the list did not show, it found nothing to offer.
- **AlmostVector** asks in its own box, **Recover unsaved work**, when it starts. If you began drawing before the box came up, it waits and asks again next time. See [Recovering unsaved work](help:vec-recovery).
- **The design is already open.** The recovery list never offers the document you have open now.

## Why there may be no copy

| Reason | What it means |
| --- | --- |
| It was less than a minute | Copies are written about once a minute, and only when something changed. Work from the last minute may be lost. |
| Auto-save is off | In AlmostCAD, Preferences > Graphics > **Auto-save every** can be Off. A copy is then written only when you switch tabs. |
| You chose Don't Save | A copy is taken away when you close with **Don't Save**. That is on purpose. |
| You saved | A clean save takes the copy away. Your saved file has the work. |
| The other program is still running | A copy that another running program is still keeping up to date is not offered. It only offers copies whose program has stopped. |
| A different browser or computer (web) | The web version keeps copies in the browser. They are not in another browser, a private window, or after clearing site data. |

## Where the copies are

On the desktop, each program keeps its copies in its own folder:
- AlmostCAD: the `autosave` folder inside `%APPDATA%\AlmostCAD`. Copies are `.ac3d` files.
- AlmostPDF: the `recovery` folder inside `%APPDATA%\JD PDF`. Copies are `.pdf` files.
- AlmostTakeoff: `jdtakeoff\recovery` inside `%APPDATA%\AlmostCAD`. Copies are `.json` files.
- AlmostVector: the `jdvector\autosave` folder inside `%APPDATA%\AlmostCAD`. Copies are `.jdv` files.

Each copy has a small file with `.meta.json` beside it that says its name and the file it was saved to. Leave those files where they are. Use the recovery list rather than opening these by hand.

## To lose less next time

- Save early with {{key:Ctrl+S}}.
- Use File > Save As… to give a new job a name right away.
- Keep Auto-save at 1 minute.

If a tab shows "The (program) tab stopped unexpectedly", see [A tab stopped unexpectedly](help:suite-troubleshoot-page-stopped). For AlmostCAD, the message adds that reloading restores any autosaved work.
