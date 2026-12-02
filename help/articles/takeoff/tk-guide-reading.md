---
program: takeoff
area: READ
kind: guide
commands: [open, reread]
keywords: [open pdf set, read sheets, drawing set, recent, drag and drop, read again, reread, sheet list, skipped sheets, fonts, turned sheet, rotated page, sideways sheet, upside down sheet, character map, zoom, pan, fit, enlarged plan, mechanical room, half inch scale, view scale, one sheet set, plan schedules and details, combined sheet]
related: [tk-open, tk-reread, tk-plan, tk-guide-review, tk-guide-glyphs, tk-guide-ocr, tk-troubleshoot-reading]
order: 10
---
# Reading a drawing set

## Open a set
1. Click [Open Drawing Set…](cmd:takeoff:open) or press {{key:Ctrl+O}}.
2. Pick the PDF. Or drop it on the page. Or click one of the sets under **Recent**.
3. A box follows the work: "Opening Sample Set.pdf…", then "Reading sheet 3 of 12…", "Reading the schedules…", "Counting on the plans (1 of 2)…" and "Putting the lists together…".
4. When it is done, a message says what was found. For example: Read 12 sheets: 3 schedules, 2 plan views, 14 to check.

Every drawing set or building model you drop (a PDF, DXF, DWG, IFC or Revit file) opens as a tab of its own. See [Working with several sets](help:tk-guide-several-sets). A file AlmostTakeoff does not open gives "… is not a drawing set (PDF, DXF, DWG) or a building model (IFC, Revit)".

While it works, the ribbon is grayed out.

## Which sheets are read
The sheet list on the left shows every page with a dot.
| Dot | Meaning |
| --- | --- |
| Lit | Read |
| Yellow | Read, but something needs a look: rows to check, text drawn as lines, or characters it could not read |
| Gray | Not read for the takeoff |

Plans, schedules and legends are read. Details, demolition, piping, controls and other sheets are listed as "(skipped)". A sheet titled for ductwork and piping together is read as a plan. A sheet whose title names a plan along with its schedules, details, sections or legend, such as "MECHANICAL PLAN, SCHEDULES AND DETAILS", is read as a plan sheet too: its drawings titled as plans are read as plans, and its schedules as schedules. A title written on two or three lines in its box is read as one title. A sheet of no known kind (Other) that says SCHEDULE on it is read for its schedules. Point at a sheet to see how many characters were read and how many rows are to check. On a sheet that should hold a plan and has none read, it says why.

On a plan sheet, the plan views drawn at 1/8" to 1/4" are counted. A plan's scale is read from under its title; when nothing is written under the drawing, the scale in the title block is used (for example SCALE: 1/4" = 1'-0" beside the sheet number), and the message after reading says which sheets were read that way. An enlarged plan up to 1/2", such as a mechanical room's, is read too, so it can be sent to AlmostCAD TAKEOFF and finished there. Its sections, details and piping plans are not. A view titled as a section, an elevation, a detail, a diagram or a riser is not read as a plan at any scale, even drawn at the plan's own scale beside it (AHU-1 SECTION VIEW at 1/4"); a plan of one part of the building, such as FLOOR PLAN - AREA B, is. A view's title may be written as big as the scale line under it, beside the view's number, the way sheets exported from a building model write it. A plan with a column of other views beside it reads up to the views above it, not only up to the first view in that column.

On a plan sheet, a column of notes beside the drawing does not cut the plan short. The plan is read from its title up the sheet. A column of details or schedules beside the plan, with its own titles higher up the sheet, does not cut it short either, when a clear gap in the drawing stands between them: the plan is read up to the top of the sheet and across to that gap.

A plan that is still not read, or read at the wrong scale, can be marked by hand: see [Read a Duct Plan](help:tk-plan).

## Turned sheets and fonts with their own order
- A sheet plotted turned on the page, such as a landscape sheet on a portrait page, is read the way it is shown. It goes under AlmostCAD TAKEOFF the right way round too.
- A sheet drawn turned on its page with nothing to show it upright, its text running up, down or upside down, is turned the right way up before it is read, and shown that way. See [OCR on scanned sheets](help:tk-guide-ocr) for how a scan's way up is found.
- A font whose character map does not match the letters it draws is read from its own glyphs when they name its letters, else by OCR where its text is drawn. See [OCR on scanned sheets](help:tk-guide-ocr).
- Some fonts keep their letters in an order of their own, such as the TrueType Roman fonts of DWG drawings, or fonts the PDF printer put in. AlmostTakeoff works the order out from the font's own text: how its letters read as words, or, when it has hardly any letters, the shapes of its digits. It never guesses. A font whose text is too short to tell is read as it stands. When a later sheet tells its order, the earlier sheet is read again.

## What is found
Under the sheets, **Found on the schedules** lists every schedule read, such as Diffusers / grilles, VAV boxes, Fans, Rooftop units, Fan coils, Unit ventilators, Duct coils / heaters, Heaters and Split systems. **Found on the plans** lists Air devices, Duct runs, Dampers & access, VAV boxes, Rooms and Legend symbols. Each shows a count, and how many are to check.

- [Duct runs](help:tk-guide-duct-runs)
- [Schedules, rooms, devices and VAV boxes](help:tk-guide-lists)
- [Legend symbols](help:tk-guide-legend)

## What the notes say about the duct
The notes of the sheets read are looked over for two things:
- Whether the duct sizes shown are clear inside (INSIDE CLEAR, CLEAR INSIDE, NET INSIDE, INSIDE DIMENSIONS) or sheet metal sizes (OUTSIDE DIMENSIONS, SHEET METAL SIZES).
- How thick the duct liner is, such as 1" THICK DUCT LINER. Few sets say it: it is usually in the specifications book.

What they say goes to AlmostCAD TAKEOFF with the takeoff, where a lined duct's sheet metal is made bigger by its liner when the sizes are clear inside. See [Duct Liner](help:cad-takeoff-liner). The CSV's Notes, what the reading noted about the set, say what was found, for example "The notes say the duct sizes shown are clear inside". AlmostTakeoff's own lists do not change for it.

## Look at a sheet
- The wheel zooms toward the pointer.
- The middle button pans. Pressing it twice quickly fits the sheet.
- {{key:F6}} fits the sheet.
- Hold {{key:Space}} and drag with the left button to pan. A plain left drag pans too.
- A click on the sheet picks the row read there.

## Read again
Click [Read Again](cmd:takeoff:reread) when the PDF changed, or after the glyph library learned something new. The set is read from its file again. Your accepts and edits stay, and so do the list, the row and the sheet you were on.

If the engine has a newer version, the duct runs are read anew. Your checks on them go, and the message says so.

## Characters and scans
- Characters no font of the set names are listed under **Characters**. See [Characters the set cannot name](help:tk-guide-glyphs).
- A scanned sheet, or text drawn as lines, is read with OCR. See [OCR on scanned sheets](help:tk-guide-ocr).

## Tips
- The status bar shows "Review saved" with the time.
- If the set will not open, see [When a set will not read](help:tk-troubleshoot-reading).
