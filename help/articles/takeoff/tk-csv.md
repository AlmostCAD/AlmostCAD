---
program: takeoff
area: SEND
kind: command
commands: [csv]
keywords: [export csv, spreadsheet, excel, list, quantities, bill of materials, takeoff list]
related: [tk-guide-send, tk-csv-layouts, tk-to-jdcad, tk-to-jductcam]
order: 90
---
# Export CSV…

Saves the whole reading as a list for Excel (.csv).

## How to use it
1. Open a drawing set.
2. Click **Export CSV…**.
3. If you have [export layouts](help:tk-csv-layouts) of your own, a box asks which **Layout**. **Standard** writes the list described here.
4. Pick where to save. The name starts as "<set name> takeoff.csv" (a layout gives its own).
5. A message says "Takeoff CSV saved" with the path.

## What is in it
- The sheet index.
- Every schedule, with its columns.
- For each plan view: the air devices with totals by type and CFM, the duct runs with sizes and lengths, duct by size, the fittings as drawn, VAV boxes and rooms.
- Notes the reading raised.

It uses your review: edited values are in, and rows you left out are not.

## Tips
- Excel reads the sizes (× and Ø) correctly.
- A word that starts with "=", "+" or "@" is written with an apostrophe so Excel shows it as text.
- If it cannot be saved, the message is "The CSV was not saved".
- For a list of what AlmostCAD built, use Export Takeoff List… in AlmostCAD. See [Send to AlmostCAM, Save Takeoff and the takeoff list](help:cad-guide-takeoff-send).

## Where it is
{{ui:SEND}}

{{show:csv}}
