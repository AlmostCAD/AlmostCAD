---
program: jdpdf
area: MEASURE
kind: command
commands: [export-takeoff]
keywords: [takeoff file, json, quantities export]
related: [pdf-measure-list, pdf-export-csv]
order: 67
---
# Export Takeoff (JSON)

Saves your measurements as a takeoff file with every item and the totals by subject.

## How to use it
1. Click **Takeoff** in the TOTALS group on the MEASURE tab. The **Takeoff JSON** button in the Measure panel does the same.
2. Pick a folder. The suggested name is "<file name> - takeoff.json".

## What is in it
- Every measurement: its page and sheet number, kind, subject, comment, length, area, perimeter or count, scale, and its points.
- Totals by kind and subject.
- All lengths are in inches and all areas in square inches, whatever units you display.

## Tips
- Measure first and give each measurement a Subject, otherwise everything of a kind lands in one total.
- It holds measurements only. For all markups, use [Export Markups (CSV)](cmd:export-csv).

## Where it is
{{ui:MEASURE › TOTALS}}
On the ribbon the button is labeled **Takeoff**.

{{show:export-takeoff}}
