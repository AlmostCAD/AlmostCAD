---
program: jdpdf
area: MEASURE
kind: command
commands: [export-csv]
keywords: [spreadsheet, excel, csv, markup log, export list]
related: [pdf-measure-list, pdf-export-takeoff, pdf-markups-table]
order: 66
---
# Export Markups (CSV)

Saves every markup in the file as a spreadsheet (CSV) you can open in Excel.

## How to use it
1. Click **CSV** in the TOTALS group on the MEASURE tab. The buttons **Export CSV** in the Markups panel and **Export CSV…** in the Markups list do the same.
2. Pick a folder. The suggested name is "<file name> - markups.csv".

## What is in it
One row per markup, in page order, with the columns: Page, Page label, Type, Subject, Comment, Text, Author, Created, Modified, Value, Length, Length unit, Area, Area unit, Count, Scale and Color.

## Tips
- It lists all markups, not only measurements.
- For quantities by item, the [Measurements](cmd:measure-list) totals or [Takeoff JSON](cmd:export-takeoff) add up measurements for you.

## Where it is
{{ui:MEASURE › TOTALS}}
On the ribbon the button is labeled **CSV**.

{{show:export-csv}}
