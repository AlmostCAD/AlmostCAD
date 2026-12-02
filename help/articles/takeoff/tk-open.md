---
program: takeoff
area: READ
kind: command
commands: [open]
keywords: [open pdf, open set, open drawing set, load set, recent sets, drag and drop pdf, ctrl o, new takeoff, ifc, revit, rvt, building model, dxf, dwg, autocad]
related: [tk-guide-several-sets, tk-guide-reading, tk-reread, tk-getting-started, tk-troubleshoot-reading, tk-guide-model, tk-guide-dxf]
order: 10
---
# Open Drawing Set…

Opens a PDF drawing set and reads it: its sheets, schedules, air devices, duct runs and rooms.

## How to use it
1. Click **Open Drawing Set…** or press {{key:Ctrl+O}}.
2. Pick the PDF, for example Sample Set.pdf.
3. Wait while a box follows the work.
4. A message says what was found, for example: Read 12 sheets: 3 schedules, 2 plan views, 14 to check.

The first list and its sheet are shown. If you reviewed this set before, your accepts and edits are still there.

It also opens an AutoCAD drawing, as a DXF (.dxf) or a DWG (.dwg; AlmostTakeoff reads DWG drawings itself): its sheets are plotted, then read like a PDF set. See [A DXF or DWG drawing](help:tk-guide-dxf).

And it opens a building model: an IFC file (.ifc) or a Revit file (.rvt). See [A building model instead of a set](help:tk-guide-model).

## Other ways to open a set
- Drop the PDF (or the DXF) on the page.
- Click a set under **Recent** on the empty screen.
- Open it from the hub's Home screen.

## Tips
- Every PDF you drop opens as a tab of its own. See [Working with several sets](help:tk-guide-several-sets).
- A set that will not open gives "… could not be read" with the reason. See [When a set will not read](help:tk-troubleshoot-reading).
- To read the same set again, use [Read Again](cmd:takeoff:reread).
- A second set opens as a tab while the first keeps reading.
- The key also works with a text box focused.

## Where it is
{{ui:READ}} · key {{key:Ctrl+O}}

{{show:open}}
