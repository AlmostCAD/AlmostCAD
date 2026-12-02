---
program: jductcam
area: Nest
kind: reference
commands: []
keywords: [piece label, label card, labels pdf, zpl, thermal printer, avery 5164, qr code, six up, label sheet, drive side]
related: [cam-nest-tools, cam-job-metadata, cam-output-files, cam-generate-job]
order: 43
summary: The PIECE LABEL card on the Nest tab and the printed labels GENERATE JOB writes.
---
# Piece labels

Every piece that comes off the table gets a label, so the crew knows what it is and how to hang it.

## The PIECE LABEL card

1. On the Nest tab, pick the **LABEL** tool.
2. Click a part. The **PIECE LABEL** card opens.
3. Read it, then press ✕ to close it.

The card shows: Piece, Item (size), Blank (size), At (X and Y on the sheet), Gauge, Conn (Side A / Side B), Seam, Piece # and Location. Empty rows are left out. It is a preview of the facts, not the printed label.

## The printed labels

GENERATE JOB writes two label files for the job, one label per piece, in cut order. A job for the coil line writes sheet labels with its coil files instead.

| File | What it is |
| --- | --- |
| Labels PDF | Six labels to a US Letter page (the Avery 5164 layout). Print on label stock or plain paper. |
| Labels ZPL | The same labels for a thermal printer, one label per piece. |

On the Job Files tab these show as "Piece labels - print sheet" and "Piece labels - thermal (ZPL)".

A label carries the job, the piece, the item and size, the gauge and material, the connectors on each end and **which sides take the drives**, the seam, the pressure class, the location, the liner, the special instruction, which program cut it, and a QR code with the whole record. The standard layout is the 6-up label.

## Changing the layout

The LABELS row on the Job Files tab has a template list, **PREVIEW** and **LABEL DESIGNER…**. In the designer you can start from a template or a new label on a stock, set a **Name**, pick the **LABEL STOCK**, add a logo (PNG), and add or remove fields, including a Code 39 barcode and a blank picture. Press **USE FOR THIS JOB**, **SAVE AS NEW** or **SAVE**. Nothing changes the cut.

## Lost or damaged labels

The RECUT / REPRINT A LABEL card on the Job Files tab reprints labels for the pieces you pick, with the number of **COPIES** you ask for. See [The Job Files screen](help:cam-job-files-screen).

Your company name prints in the footer. Set it in the COMPANY section of Shop Standards. See [Shop Standards](help:cam-standards-screen).

## Where the label data comes from

- PROJ in the job bar.
- Piece #, Location / Zone, Liner and Special instr. on the Takeoff tab. See [Job details for the label](help:cam-job-metadata).
- Pressure class in SEAM & CONSTRUCTION.

> Note: Labels are written only when the job has pieces. If you do not see them on the Job Files tab, check the job. See [The files a job writes](help:cam-output-files).
