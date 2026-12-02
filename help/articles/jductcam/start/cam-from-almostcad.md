---
program: jductcam
area: Hub
kind: guide
commands: []
keywords: [send to almostcam, flat patterns, duct design, jductcam fitting, start almostcam, duct job, almostcad duct]
related: [cam-open-from-hub, cam-job-from-takeoff, cam-fitting-reference, cam-troubleshoot-not-found]
order: 5
summary: How AlmostCAD's DUCT tools use AlmostCAM, and which buttons start it or send it work.
---
# Sending from AlmostCAD

AlmostCAD models the duct in 3D. AlmostCAM makes the cut patterns. The two talk to each other through the engine AlmostCAM runs on your PC.

## What AlmostCAD asks AlmostCAM for

- The flat patterns (blanks) of a duct fitting.
- The 3D shape of any fitting AlmostCAM can cut.
- The list of fittings AlmostCAM knows.

Every allowance, notch and seam number stays in AlmostCAM's shop standards. AlmostCAD never uses its own.

## The buttons

All of these sit in AlmostCAD's DESIGN workspace on the {{ui:DESIGN › DUCT › ALMOSTCAM}} group:

| Button | What it does |
| --- | --- |
| **AlmostCAM Fitting** | Places any fitting AlmostCAM cuts, with AlmostCAM's own 3D of it. It goes to AlmostCAM with the duct job. |
| **Flat Patterns (AlmostCAM)** | Shows the shop blanks of the selected duct fitting, straight from AlmostCAM. |
| **Send to AlmostCAM** | Opens the duct job: nest preview, Generate in AlmostCAM, or save the job file. |
| **Start AlmostCAM** | Starts AlmostCAM on this PC, without a browser window, so the flat patterns and cutting work. |

The same fitting dialogs show a "Shop fitting #" pick. See [Shop fitting numbers](help:cam-fitting-numbers).

## Steps: get flat patterns for a fitting

1. In AlmostCAD, make sure AlmostCAM is running. Press Start AlmostCAM, or open the AlmostCAM tab in the hub.
2. Select the duct fitting in your design.
3. Press Flat Patterns (AlmostCAM).

## Steps: cut a duct job

1. Press Send to AlmostCAM.
2. Check the nest preview.
3. Press Generate, or save the job file.

## If AlmostCAM is not running

Without AlmostCAM, AlmostCAD can still draw a straight duct's approximate blank from its sizes. Fittings and exact blanks need AlmostCAM. Set the folder, port and Python on the Duct page of Preferences if AlmostCAD cannot find it. See [Opening AlmostCAM from the hub](help:cam-open-from-hub).

> Note: In the web version of the suite these buttons are not there, because AlmostCAM is desktop only.
