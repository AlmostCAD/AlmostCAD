---
program: jductcam
area: Job Files
kind: reference
commands: []
keywords: [job files, generated, written to, open folder, refresh, copy path, output, out folder, file list, size, type, reports, shop ticket, cut list, recut, reprint, labels, dxf layers, nothing was written]
related: [cam-generate-job, cam-output-files, cam-gcode-output, cam-piece-label]
order: 70
summary: The Job Files tab: the files a job wrote, the printed reports, labels, and recut and reprint.
---
# The Job Files screen

The Job Files tab is titled **JOB FILES — <job number>**. It lists the files of the job, and it has cards for reports, labels, recuts and reprints.

## The buttons at the top

- **OPEN FOLDER** shows the job's folder. It appears only where this PC can show it.
- **REFRESH** reads the folder again.

## Before you generate

The tab shows **NO FILES FOR THIS JOB YET** and the line "Generate the job to write cut programs, DXF and labels. Reports and recuts are below." It has its own **GENERATE JOB** button.

## After you generate

**FILES (n)** is a table of every file in the job's folder:

| Column | What it shows |
| --- | --- |
| FILE | The file name. Click it to download. |
| TYPE | What it is (see the list below). |
| SIZE | The size. |
| WRITTEN | The date and time the engine wrote it. |
| DOWNLOAD | A download button. |

Each row has its own **OPEN FOLDER**. Under the table, **Written to** gives the folder on your PC, with **COPY PATH**.

The types include:

- Plasma G-code, or Machine program on another machine
- DXF - nest
- Piece labels - print sheet, and Piece labels - thermal (ZPL)
- Shop ticket and Cut list, as PDF or CSV
- Items not cut, Job snapshot and Job report
- Recut and label reprint files
- Coil line list and coil line sheet labels

## Banners

- **NOTHING WAS WRITTEN — <reason>**: GENERATE JOB did not write. Fix the reason and press **RETRY**.
- **ENGINE OFFLINE**: the engine is not answering, so files cannot be listed or written. Your takeoff is safe. Press **RETRY**.
- **FILES NOT LISTED**: the folder could not be read. Press **TRY AGAIN**.

## The REPORTS card

The card starts with a **DXF LAYERS** note that lists the layer names the DXF files use. See [The files a job writes](help:cam-output-files).

- **SHOP TICKET** and **CUT LIST**, each as PDF or CSV.
- The report pack, each as PDF or CSV: **SHEET CUT LIST**, **FITTING COUNT**, **FITTING WEIGHT**, **METAL BY GAUGE**, **REINFORCING**, **TURNING VANES**, **BOUGHT OUT** and **CHANGE ORDERS**. **THE WHOLE PACK** puts all eight in one file.
- **LABELS**: pick a template, **PREVIEW** it, or open **LABEL DESIGNER…**. See [Piece labels](help:cam-piece-label).

## RECUT / REPRINT A LABEL

Use this when one piece was spoiled or a label was lost.

1. Type how many in **COPIES**. Type part of an item or piece name in **FILTER** to shorten the list.
2. In the **ITEM / PIECE / WHAT** table, press **RECUT** or **REPRINT LABEL** on the row.
3. **RECUT ALL** and **REPRINT LABELS** do every listed row.

A recut writes new programs for those pieces and nothing else, in files named with RC and a number. The programs already written are not touched. A reprint writes new label files, named with RP.

## Good to know

- The list shows what is in the job's folder, not what you did this session. Open the job later and the files are still there.
- The files are written to a folder named after the job number. Change the job number and you get a new folder.

See [The files a job writes](help:cam-output-files) for what is in each file.
