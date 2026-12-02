---
program: jductcam
area: Job Files
kind: reference
commands: []
keywords: [output files, cnc, dxf, labels pdf, zpl, report txt, out folder, file names, 001, sheet number, where do files go, layers]
related: [cam-generate-job, cam-job-files-screen, cam-piece-label, cam-gcode-output]
order: 105
summary: Each file a job writes, its name and what is in it.
---
# The files a job writes

GENERATE JOB writes everything into one folder named after the job number, inside the `out` folder next to the AlmostCAM program. The Job Files tab names the exact folder under the table, in the line **Written to**. A saved job file is not in this folder. See [Saving and opening jobs](help:cam-jobs-saving).

## The files

For job number 5001 with two sheets:

| File | What it is |
| --- | --- |
| 5001-001.cnc, 5001-002.cnc | The cut programs, one per sheet. The sheet number is three digits. |
| 5001-001.dxf, 5001-002.dxf | The nest of each sheet as a drawing. The layers are listed below. |
| 5001-labels.pdf | The piece labels, six to a US Letter page. |
| 5001-labels.zpl | The same labels for a thermal printer. |
| 5001-report.txt | The job report. |
| 5001-job.json | A snapshot of the job and the standards it was cut with. |
| 5001-SKIPPED.txt | Only when items were skipped. It lists them and why. |

A job for the coil line writes a coil list (CSV and text) and sheet-length labels as well.

The Job Files tab calls them: Plasma G-code, DXF - nest, Piece labels - print sheet, Piece labels - thermal (ZPL), Job report, Job snapshot and Items not cut. The reports you make there add their own files: shop ticket, cut list and the report pack as PDF or CSV. A recut adds files named with RC and a reprint adds files named with RP.

## The DXF layers

Every DXF uses the same layers:

| Layer | Colour | What is on it |
| --- | --- | --- |
| OUTER_PROFILES | white | Each piece's outside cut, and the separation cut |
| INTERIOR_PROFILES | red | Holes inside a piece |
| BEND_UP | green | Fold lines |
| BEND_DOWN | blue | A fold that breaks the other way |
| ETCH | magenta | Marks and piece numbers. Marked, not cut through. |
| TEXT | yellow | Piece names |

The Job Files tab shows the same names in its DXF LAYERS note. A shop can change the names in the standards. A standards file from before this layer set keeps CUT, BEND and TEXT.

## The job report

A plain text file. It lists:

1. The sheets: how many pieces, how much coil, the utilization.
2. A line per item: how many blanks, the size and the gauge.
3. A note on which sheets are which gauge and material, and the feed each runs at.
4. Any **WARNING** lines, such as unverified shop standards, a gauge with no feed, a hand layout that was ignored, or a transition's VERIFY note.
5. The metal weight.

> Tip: Read the WARNING lines before you cut. They are the program's own list of numbers that have not been proven on your table.

## Good to know

- The file names use the job number. A new JOB # makes a new folder.
- The shop's own numbering is kept: the first sheet is -001.
- The files are plain text (.cnc, .txt, .dxf, .zpl), so you can open them in a text editor to check them. The PDF and CSV reports open in the usual programs.
