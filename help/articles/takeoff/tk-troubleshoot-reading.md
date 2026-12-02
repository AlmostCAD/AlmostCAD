---
program: takeoff
area: READ
kind: troubleshoot
commands: []
keywords: [will not open, could not be read, no pages, not a pdf, grayed out, button disabled, nothing to check, no plan view, no plan view read, nothing found, skipped sheet, characters not read, cannot send, ask ai not working, checks went, layers failed, nonsense text, text layer does not match, sheet turned, sideways, schedule cells ran together]
related: [tk-getting-started, tk-guide-reading, tk-plan, tk-guide-ocr, tk-guide-glyphs, tk-guide-ask-ai, tk-guide-send]
order: 900
---
# When a set will not read

Find the message or the symptom, then follow the fix.

## Messages
| You see | What it means | What to do |
| --- | --- | --- |
| "… could not be read: …" | The set did not open. The reason follows. | Check the PDF opens in AlmostPDF. If it is protected or damaged, get a fresh copy. |
| "the file has no pages" | The PDF is empty. | Get a fresh copy. |
| "… is not a drawing set (PDF, DXF, DWG) or a building model (IFC, Revit)" | You dropped a file AlmostTakeoff does not open. | Drop the drawing set's PDF, or a DXF, DWG, IFC or Revit file. |
| "Nothing left to check: every row was read right or checked" | No row is marked ! | You are done reviewing. Send it. |
| "No plan view was read: there is no takeoff to send" | The set has no plan sheet it could follow. | Point at the plan sheet in the sheet list to see why. Then use [Read a Duct Plan](help:tk-plan): drag a box around the plan and pick its scale. |
| "Nothing to send to AlmostCAD: no duct run of … is in the takeoff" | Every run of that view was left out or none was read. | Undo your Leave it out ticks with **Use the Reading**. |
| "Nothing to cut: no duct run … is in the takeoff" | The same, for AlmostCAM. | Same fix. |
| "AlmostCAD could not open it" | AlmostCAD refused the takeoff. | Close any open dialog or command in AlmostCAD and send again. |
| "AlmostCAM did not take it" | AlmostCAM did not answer. | Open the job file it saved with FILE > IMPORT in AlmostCAM. |
| "The review could not be saved" | Your accepts and edits were not written. | Check the disk. Do not close the tab yet. |
| "The sheet could not be sorted into layers" | Layers failed on that sheet. | Turn Show as layers off and on. |
| "The duct runs were read anew by this version: your N checks of them went" | The engine got an update. | Check the duct runs again. Other checks stay. |
| "Ask AI needs the AlmostCAD desktop app (LM Studio on this PC)" | You are in the web version. | Use the desktop app. |
| "no model is loaded in LM Studio" | The server has no model. | Load a vision model. See [Ask AI](help:tk-guide-ask-ai). |
| "… went quiet: nothing came from it for 60 seconds" | The model stopped writing in the middle of an answer, for as long as File › Preferences… › Local AI › Give up after (seconds) says (60 at first). | What it wrote is kept in the list. Ask again, load a smaller model, or give it more time there. See [Ask AI](help:tk-guide-ask-ai). |

## Symptoms
**A sheet is gray and says "(skipped)".** Its kind, such as details, demolition, piping or controls, is not read for the takeoff. If it holds a duct plan anyway, use [Read a Duct Plan](help:tk-plan).

**Found on the plans says "no plan view read".** No plan was read on any sheet. Point at the plan sheet in the sheet list: its tooltip says why, for example "no scale was read under its drawings' titles, nor in its title block". Click **Read a Duct Plan…** under it, drag a box around the plan and pick its scale. See [Read a Duct Plan](help:tk-plan).

**Found on the plans says "nothing found on the plan views read".** A plan was read but nothing was counted on it. Its scale may be wrong, or its area may be cut short. Mark it with [Read a Duct Plan](help:tk-plan) at the scale it is drawn at.

**A sheet has a yellow dot and "N of M characters read".** Some characters could not be named. See [Characters the set cannot name](help:tk-guide-glyphs).

**The status bar says "it needs OCR".** Its text is drawn as lines. See [OCR on scanned sheets](help:tk-guide-ocr).

**A message says a sheet's "text layer does not match the letters drawn".** The PDF's text behind those letters was wrong. It was set aside and read by OCR where it is drawn. Check the words it names as unsure with **Next to Check**. See [OCR on scanned sheets](help:tk-guide-ocr).

**A sheet shows turned compared to the PDF in another viewer.** It is drawn sideways or upside down on its page, and AlmostTakeoff turned it the right way up to read it. Its tooltip says so. See [OCR on scanned sheets](help:tk-guide-ocr).

**A scanned schedule's cells ran together, or a "|" showed in a cell.** A rule was read as a letter. AlmostTakeoff now cuts such words at the rules and reads those cells one by one. If a cell is still wrong, edit its row. See [OCR on scanned sheets](help:tk-guide-ocr).

**Buttons are grayed.**
- While AlmostTakeoff is busy, the whole ribbon is grayed. Wait for the box to go.
- Accept, Edit and Ask AI need a picked row.
- The two sends need a plan view in the set.
- Ask AI and To AlmostCAM are not in the web version.

**Ctrl+K says the command cannot run.** It says why, for example "Open a drawing set first" or "Pick a row in the list first".

**Rows I fixed came back.** Read Again keeps your edits. A newer engine can read the duct runs anew and drops your checks on them. The message says so.

**A shape is read as the wrong letter.** Teach it in [Characters the set cannot name](help:tk-guide-glyphs).
