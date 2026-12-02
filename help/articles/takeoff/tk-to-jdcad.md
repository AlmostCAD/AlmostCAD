---
program: takeoff
area: SEND
kind: command
commands: [to-jdcad]
keywords: [send to almostcad, to takeoff, build in 3d, jdcad, takeoff workspace, hand over, open in almostcad]
related: [tk-guide-send, tk-to-jductcam, tk-csv, cad-guide-takeoff-open, cad-takeoff-opentakeoff]
order: 70
---
# To AlmostCAD TAKEOFF

Sends the takeoff to AlmostCAD's TAKEOFF workspace, where the duct is built, checked and edited.

## How to use it
1. Finish the review. See [The review screen](help:tk-guide-review).
2. Click **To AlmostCAD TAKEOFF**.
3. If the set has more than one sheet with a plan on it, pick one in the **Which Sheet** window and click **Send to AlmostCAD**.
4. AlmostCAD comes to the front. A message says what was sent, for example: Sent to AlmostCAD TAKEOFF: 38 items.

The takeoff is saved beside the set as a .json file, named after the sheet (or, for a sheet with one plan view, after the view).

## What goes
The duct runs, air devices, VAV boxes and rooms of every plan view on the sheet, with your accepts and edits. What you left out does not go. The air devices are joined to the ducts the way AlmostCAD builds them.

## Tips
- Each sheet is one takeoff: its plan views go together, each where it is drawn on the sheet, and the whole sheet is drawn under it. A view drawn at a different scale from the others on its sheet is a takeoff of its own.
- If AlmostCAD is busy with a dialog or a command, it cannot take the takeoff. The message says "AlmostCAD could not open it". Close the dialog and send again.
- If a takeoff is already open in AlmostCAD, it asks whether to open this one in a new design or in place of the other. Nothing you corrected there is lost without asking.
- The button is grayed out when the set has no plan view. A plan sheet counts once its scale is read, under the drawing or in the title block; point at the button to see why it is grayed out.
- If every run was left out, the message is "Nothing to send to AlmostCAD: no duct run of … is in the takeoff".
- After it arrives, see [Opening a takeoff](help:cad-guide-takeoff-open).

## Where it is
{{ui:SEND}}

{{show:to-jdcad}}
