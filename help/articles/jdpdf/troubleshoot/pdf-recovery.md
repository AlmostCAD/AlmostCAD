---
program: jdpdf
area: File menu
kind: troubleshoot
keywords: [crash, lost work, autosave, recover, unsaved, closed by accident, power loss, recovery copy]
related: [pdf-save, pdf-close, suite-recovery]
order: 90
---
# Recovering unsaved work

If AlmostPDF closes before you save, your work is usually not lost. AlmostPDF writes a recovery copy of every file that has unsaved changes, about once a minute.

## When a crash happened
1. Start AlmostPDF again.
2. A box headed **RECOVER UNSAVED WORK** lists each file that was not saved, with when it was recovered and where it was last saved ("Never saved" for a new file).
3. For each file pick:
   - **Open Recovered**: opens the recovered copy. It is still unsaved, so save it to keep it. It saves back to the file it came from.
   - **Open Last Saved**: opens the file as it was when you last saved. The recovered changes are thrown away. It is not available for a file that was never saved.
   - **Discard**: throws the recovered changes away.
4. **Later** keeps them all for next time.

## How it works
- A copy is written about every 60 seconds, but only for files with changes. The web version does the same, and also when you leave or hide the page.
- Saving a file, or closing it with **Don't Save**, takes its copy away.
- The recovery copies are on your own computer (in the browser, for the web version).
- When the hub shows another tab, it asks AlmostPDF to write the copies at once.

## If nothing is offered
- The file may have been saved or closed on purpose.
- In the web version the copies are kept in the browser. A different browser, a private window or cleared site data does not have them.
- Work done in the last minute before the crash may not be in the copy.

> Tip: Press {{key:Ctrl+S}} often. A recovery copy is a safety net, not a replacement for saving.

See also [Recovery in the suite](help:suite-recovery).
