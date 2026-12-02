---
program: jductcam
area: Getting started
kind: start
commands: []
keywords: [ductcam, jductcam, duct cam, almost cam, pattern software, flat pattern, plasma program, nesting, cnc]
related: [cam-open-from-hub, cam-screens-overview, cam-guide-first-job, cam-gcode-output, suite-getting-started, suite-hub]
order: 1
summary: What AlmostCAM is for, how to open it from the hub, its six screens, and the path from one fitting to a cut program.
---
# Getting started with AlmostCAM

AlmostCAM (formerly JDuctCAM) is the shop's cutting program for duct. You type in the duct sizes, it lays out the flat patterns, nests them on the coil and writes the cut program for the plasma table.

It does the whole job in one pass: **sizes in, flat patterns, nest, G-code out.** There is no CAD step and no other program in the middle.

## What it makes

- A flat pattern for every piece of every fitting, with the notches, tapers and allowances your shop rules call for.
- A nest of those pieces on the coil, one sheet at a time. The pieces are fitted to their true shapes, so they lock in against each other and waste less metal.
- One cut program (.cnc) per sheet, in the dialect the plasma table runs.
- A nest drawing (.dxf) per sheet, piece labels (a print sheet and a thermal-printer file) and a job report.
- On request: a shop ticket, a cut list and a pack of lists (fitting count, weights, metal by gauge and more).

## Opening it

In the hub, AlmostCAM is a tab. Click its tile on Home, or its tab if it is already open. The hub starts AlmostCAM's engine for you the first time. See [Opening AlmostCAM from the hub](help:cam-open-from-hub).

> Note: AlmostCAM runs only on the desktop suite. The web version has no AlmostCAM tab.

## The six screens

AlmostCAM has six tabs across the top, under the job bar:

1. **Takeoff** is where you list the fittings and type their sizes.
2. **Nest** shows the pieces laid out on the coil, and lets you move them.
3. **Cut Programs** shows the G-code for each sheet.
4. **Estimate** prices the job from your shop rates.
5. **Shop Standards** holds every allowance, notch and feed your shop uses.
6. **Job Files** lists what GENERATE JOB wrote to disk and writes the shop reports.

The Takeoff tab is not the same program as AlmostTakeoff. AlmostTakeoff reads drawings; AlmostCAM's Takeoff tab is the list of fittings you are going to cut. See [The six screens](help:cam-screens-overview).

## Your first cut program

1. Open the AlmostCAM tab.
2. Type a **JOB #** in the job bar.
3. On the Takeoff tab, pick the fitting, type its **Width**, **Depth**, **Length** and **Quantity**.
4. Pick the connectors, lock and gauge.
5. Look at the Nest tab, then the Cut Programs tab.
6. Press **GENERATE JOB**.

The full walk-through is in [Your first fitting to G-code](help:cam-guide-first-job).

## Keeping your work

Use **FILE > SAVE** to keep the job under a name and **FILE > OPEN** to come back to it. AlmostCAM also keeps one autosave copy and offers to restore it if the program closed with unsaved work. See [Saving and opening jobs](help:cam-jobs-saving).

## Other ways jobs get here

- From AlmostCAD, a duct design can be sent to AlmostCAM. See [Sending from AlmostCAD](help:cam-from-almostcad).
- From AlmostTakeoff or AlmostCAD's TAKEOFF workspace, a whole job can arrive ready to nest. See [Jobs from AlmostTakeoff and TAKEOFF](help:cam-job-from-takeoff).
- From a spreadsheet: **FILE > IMPORT TAKEOFF TABLE** reads rows copied from Excel or a CSV file.

## Good to know

- Every number the program cuts with lives on the Shop Standards tab. Numbers marked MEASURED were checked against the shop's own cut files. Numbers marked VERIFY have not been proven on metal yet; cut a first article before you trust them. See [What the shop rules control](help:cam-shop-rules).
- A new install runs on neutral numbers and says so in the job bar: **NEUTRAL DEFAULTS — VERIFY BEFORE CUTTING**. The notice clears once your own measured values are saved.
- If a tab will not open, see [AlmostCAM not found](help:cam-troubleshoot-not-found) and [Python is missing](help:cam-troubleshoot-python).
