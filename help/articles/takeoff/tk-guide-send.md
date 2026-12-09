---
program: takeoff
area: SEND
kind: guide
commands: [to-jdcad, to-jductcam, csv]
keywords: [send takeoff, to cam, export csv, plan view, which plan view, which sheet, one takeoff per sheet, job, hand over, send to almostcad, send to almostcam, spreadsheet]
related: [tk-guide-steps, tk-to-jdcad, tk-to-jductcam, tk-csv, tk-guide-review, cad-guide-takeoff-open, cad-guide-takeoff-send, cam-getting-started]
order: 100
---
# Sending the takeoff

When the review is done, send the takeoff on. All three sends use your review: rows you accepted or edited, and none that you left out.

The step bar under the ribbon is the short way to AlmostCAD: it takes the sheets you picked to TAKEOFF, or all the way to the shop drawing in one go. See [The step bar](help:tk-guide-steps).

## Which one
| You want | Click |
| --- | --- |
| To check and edit the duct in 3D, then build it | [To AlmostCAD TAKEOFF](cmd:takeoff:to-jdcad) |
| To make the fittings in AlmostCAM, straight from the plan | [To AlmostCAM](cmd:takeoff:to-jductcam) |
| A list for Excel | [Export CSV…](cmd:takeoff:csv) |

## To AlmostCAD TAKEOFF
1. Click **To AlmostCAD TAKEOFF**.
2. If the set has more than one sheet with a plan on it, a window asks **Which Sheet**. Pick one and click **Send to AlmostCAD**. Each sheet is one takeoff: its plan views go together, each where it is drawn on the sheet, and the whole sheet is drawn under it. A view drawn at a different scale from the others on its sheet is a takeoff of its own.
3. A box says "Sending to AlmostCAD TAKEOFF…".
4. AlmostCAD comes to the front with the takeoff open. A message says what was sent, for example: Sent to AlmostCAD TAKEOFF: 38 items (saved as Sample Set M-101 HVAC - FIRST FLOOR PLAN.takeoff.json).
5. In AlmostCAD, build the takeoff. See [Opening a takeoff](help:cad-guide-takeoff-open).

If a takeoff is already open in AlmostCAD, it asks first: open this one in a **New Design**, **Replace It** (Undo brings the other back), or **Cancel**. AlmostTakeoff's message says "Sent to AlmostCAD: a takeoff is open there, so it asks first whether to open this one in a new design".

The takeoff is saved beside the set as a .json file. If that folder cannot be written, it goes in Documents and the message says so. If AlmostCAD cannot take it, the message says "AlmostCAD could not open it". Close any open dialog in AlmostCAD and send again.

When a sheet has two plan views, the second view's duct runs and air devices are numbered on from the first's, so no name is used twice: for example, Area A's SA-1 to SA-22, then Area B's from SA-23. Each view's notes start with the view's name.

If every duct run of the sheet was left out, the message is "Nothing to send to AlmostCAD: no duct run of … is in the takeoff".

## To AlmostCAM
This one is for the desktop app. It makes a job of the duct runs, and sends it to AlmostCAM without going through AlmostCAD.
1. Click **To AlmostCAM**.
2. With more than one sheet, the **Which Sheet** window has the choice **All sheets (one job)**. Pick one sheet or all.
3. A box says "Making the AlmostCAM job…" and then "Sending to AlmostCAM…".
4. AlmostCAM opens the job. A message says how it went, for example: Sent to AlmostCAM as job "Sample Set M-101": 38 of 40 pieces read, 2 to look at there.
5. In AlmostCAM, look at the pieces it marks and generate the job. See [AlmostCAM first steps](help:cam-getting-started).

With all sheets in one job, each piece is named after its sheet.

If AlmostCAM did not take it, the message says why. The job is saved beside the set as a .json file, for **FILE > IMPORT** in AlmostCAM.

"Nothing to cut: no duct run … is in the takeoff" means every run was left out.

> Tip: To fix the duct first, send it to AlmostCAD TAKEOFF, build it, correct it, and send from there. See [Send to AlmostCAM](help:cad-guide-takeoff-send).

## Export CSV
1. Click **Export CSV…**.
2. Pick where to save. The name starts as "<set name> takeoff.csv".
3. A message says "Takeoff CSV saved" with the path.

The file holds the sheet index, every schedule, and for each plan view:
- the air devices with a totals table by type and CFM;
- the duct runs with their sizes and lengths, then duct by size;
- the fittings as drawn (elbows by angle, transitions, taps and tees, end caps);
- VAV boxes and rooms;
- notes the reading raised.

Excel reads the sizes correctly.

## Tips
- The ribbon buttons are grayed out until there is a plan view to send.
- The web version has no To AlmostCAM.
- Changed your mind about a row? Fix it and send again.
