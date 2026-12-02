---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.openTakeoff, takeoff.openSheet]
keywords: [load takeoff, open sheet, underlay, pdf under takeoff, bring takeoff in, send from takeoff, scale of sheet, which page]
related: [cad-takeoff-opentakeoff, cad-takeoff-opensheet, cad-guide-takeoff-lineup, cad-guide-takeoff-build, tk-guide-send]
order: 10
---
# Open a takeoff and its sheet

A takeoff is the list of duct, boxes and devices AlmostTakeoff read from a drawing set. Its sheet is the plan page it came from. Under the takeoff, the sheet shows you the duct that was drawn, so you can see if the duct built stands in the right place.

## Open a takeoff from AlmostTakeoff
1. In AlmostTakeoff, click **To AlmostCAD TAKEOFF**. If the set has more than one plan view, pick the view.
2. AlmostCAD comes to the front in the TAKEOFF workspace. The takeoff opens and starts to build.
3. A message says "Sample Set M-101 First Floor: 42 items to read (from AlmostTakeoff)".
4. The sheet comes with it. On the desktop app it is found next to the takeoff file. In the web version it comes along from AlmostTakeoff.

If AlmostCAD has a window open, a sketch in progress or a command running, it refuses. AlmostTakeoff's tab says why. Close the window or finish the command, then send again.

## When a takeoff is already open
A design holds one takeoff. If one is open when you send another, or when you open one with **Open Takeoff…**, AlmostCAD asks first ("A takeoff is open"):
- **New Design** opens the new takeoff in a design of its own, in a new tab; the design here stays open as it is. A new design takes the takeoff's name, so Save As offers it.
- **Replace It** opens the new takeoff here, in place of the one you had. Undo (Ctrl+Z) brings that one back.
- **Cancel** keeps the takeoff you have. A message says the other was not opened.

Save your corrected takeoff before you send the next view of the same set, or pick **New Design**.

## Open a takeoff from a file
1. Go to the TAKEOFF workspace.
2. Click **Open Takeoff…** and pick the .json file. A file from **Save Takeoff…** opens the same way, with your edits.
3. The takeoff starts to build.

## Open the sheet
If a message says "Open its sheet (Sample Set.pdf, page 3) to see the takeoff over it: SHEETS > Open Sheet", do this:
1. Click **Open Sheet…** and pick the PDF drawing set.
2. If the PDF has many pages, the window shows a picture of each page. The page the takeoff was read from is already picked. If it is not, pick the page with the plan. Double-click a page to open it.
3. If the takeoff does not know the scale, pick the scale from the **Scale** list. Otherwise it says "From the takeoff".
4. Click **Open**.

The sheet is drawn under the takeoff. A big sheet takes a few seconds the first time. A message says "Drawing the sheet…".

## Check that it sits right
1. Play or Build All.
2. Look at the duct built against the duct drawn on the sheet.
3. If it is off, use [Line Up the Sheet](help:cad-guide-takeoff-lineup).

## Tips
- If a sheet is already open and you open a takeoff read from another page of the same set, the sheet under it is changed to the right page. A message says so. If the set cannot be read again, the message tells you which page to pick with Open Sheet.
- Only one page of the PDF is kept with the design.
- To hide the sheet, use [Sheet](cmd:takeoff.sheetShow). To take the takeoff out, use [Remove Takeoff…](cmd:takeoff.remove).
- The panel's first row, **Reading**, shows the sheet's name. If it says "(not open) — SHEETS > Open Sheet", open the sheet.
