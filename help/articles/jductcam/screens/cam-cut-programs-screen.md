---
program: jductcam
area: Cut Programs
kind: reference
commands: []
keywords: [cut programs, gcode viewer, preview, program text, cnc preview, sheet program, check the code, nc, copy, save cnc, print, stale, engine offline, feed]
related: [cam-gcode-output, cam-generate-job, cam-cut-order, cam-feeds, cam-troubleshoot-fitting]
order: 50
summary: The Cut Programs tab: the list of sheet programs and the real G-code of the one you pick.
---
# The Cut Programs screen

The Cut Programs tab is the G-code preview. It shows the program each sheet will cut, as the engine will write it, before you write any files.

## What is on it

| Part | What it shows |
| --- | --- |
| Left list | **CUT PROGRAMS (n)**. One row per sheet: the program name, such as 5001-001.cnc, the parts, the coil length and the utilization, then a stock line such as "24 ga Galvanized · F250 · 38 pierces · ~6.5 min". |
| G-CODE pane | The whole program of the selected sheet, line by line. |
| COPY, SAVE .CNC, PRINT | Copy the program, save it as a .cnc file, or print it. |

Each sheet has its own gauge, material and feed, so the F number can differ from row to row. The feed shows "(estimate)" only if the engine did not give it.

## Steps: check a program

1. Open the **Cut Programs** tab.
2. Click a sheet in the left list.
3. Read the program in the G-CODE pane. Scroll to the end to see the separation cut, the park move and M30.

What each line means: [What the program posts](help:cam-gcode-output).

## Messages you may see

- **NO CUT PROGRAMS**: the job has no items. Press **GO TO TAKEOFF** or **LOAD SAMPLE JOB**.
- **STALE — LAST GOOD RUN**: the engine refused the job. The programs are from the last run that worked. Do not cut from them. Fix the item first.
- **ENGINE OFFLINE**: the engine is not answering, so there is no program to show. Nothing stands in for one. Press RETRY in the header when it is back. See [AlmostCAM stopped](help:cam-troubleshoot-stopped).
- "Everything in this job goes to the coil line": the job has only coil-line items, so there is no table program.

## Good to know

- The text is the same program GENERATE JOB writes to the .cnc file. Changing the nest or an item changes it.
- The feed on the F line comes from the gauge and material. See [Materials, gauges and feed rates](help:cam-materials).
- The tab does not save anything to the job folder. To write the files, press GENERATE JOB.

> Warning: Only trust a program that starts with G90 and G70. The screen never makes up a program of its own. If there is no real program, it shows none.

## Where it is

The third tab of AlmostCAM, under the job bar.
