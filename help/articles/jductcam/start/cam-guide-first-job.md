---
program: jductcam
area: Getting started
kind: guide
commands: []
keywords: [first job, tutorial, walk through, how do i cut, make a cut program, straight duct to gcode, quick start]
related: [cam-getting-started, cam-takeoff-screen, cam-nest-screen, cam-generate-job, cam-gcode-output]
order: 4
summary: Enter one straight duct, check its flat patterns and nest, and write the cut program.
---
# Your first fitting to G-code

This walk-through takes one run of straight duct from sizes to a cut program. A fresh AlmostCAM already has one item in it, A-01, so you can edit it instead of starting from nothing.

## Before you start

- Open the AlmostCAM tab. See [Opening AlmostCAM from the hub](help:cam-open-from-hub).
- Look at the Shop Standards tab and make sure it holds your shop's numbers. Anything marked VERIFY has not been proven on metal.

## Steps

1. In the job bar, type your job number in **JOB #**. Use letters, numbers, dashes or underscores. The cut files are named after it. Type a project name in **PROJ** if you want it on the labels.
2. On the **Takeoff** tab, look at the left list, JOB ITEMS. The first item is A-01. Click it.
3. In the fitting library, make sure the **Straight duct** tile is lit. Clicking another tile changes the selected item to that fitting.
4. In the right-hand boxes under **DIMENSIONS — INSIDE, INCHES**, type the inside sizes: **Width**, **Depth**, **Length** and **Quantity**. Fractions are fine: "59 1/2" or "59-1/2". The size chips in the bar above the preview (8×8 up to 24×12) set the width and depth in one click.
5. Under **MATERIAL**, pick the **Gauge** and **Material**.
6. Under **CONNECTORS**, pick **Side A conn.** and **Side B conn.** Side A is the orange end, Side B the blue end.
7. Under **SEAM & CONSTRUCTION**, pick the **Lock** and **Construction** (Two L pieces, One-piece wrap, 4 panels or Pinwheel).
8. Check the preview. The cards under it show the exact shape that will be cut. The **COMPUTED** box tells you the blank size and whether it fits the coil.
9. To add another fitting, press **+ ADD**. It adds an item that starts from the last one and opens the fitting picker so you can choose what it is. To repeat the selected item as it is, press **DUPLICATE**. To add a long straight run in full joints, press **+ RUN…**.
10. Open the **Nest** tab. Check the sheet, the utilization and the red separation line.
11. Open the **Cut Programs** tab and look at the first lines of a program.
12. Choose **FILE > SAVE** if you want to keep the job under a name.
13. Press **GENERATE JOB**. The program jumps to the Job Files tab and lists everything it wrote.

## What you end up with

One .cnc program per sheet, one .dxf nest per sheet, the labels and a job report, all in the job's output folder. See [GENERATE JOB](help:cam-generate-job) and [The files a job writes](help:cam-output-files).

> Shop tip: Cut a first article of any fitting you have not run before, and especially anything with a VERIFY flag. The program warns about unproven numbers in the job report.

## If something stops you

- The COMPUTED box says "OVER COIL — SPLIT" or "OVER STOCK — SEE NOTES", or a yellow notice says a piece is larger than the table can cut. The blank is too big for the coil or the table. See [A job that will not nest](help:cam-troubleshoot-nest).
- A red notice says an item "cannot be cut" and gives the reason. See [A fitting that will not generate](help:cam-troubleshoot-fitting).
- GENERATE JOB shows a red NOTHING WAS WRITTEN banner on the Job Files tab. The same page lists the cause.
