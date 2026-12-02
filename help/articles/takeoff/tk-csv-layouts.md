---
program: takeoff
area: SEND
kind: command
commands: [csv-layouts]
keywords: [export layout, csv template, custom csv, estimate sheet, columns, sections, export template, rename columns, column order]
related: [tk-csv, tk-guide-send, suite-templates]
order: 92
---
# Export Layouts…

An export layout is your own shape for the takeoff CSV: lines at the top, the sections you want in your order, and the columns you pick, named your way.

## Make a layout
1. Click **Layouts** (Export Layouts…) in SEND. In the window, click **New Layout…**. A new layout starts with every section and column ticked.
2. Give it a **Name** and a **Description**.
3. Type the **Lines at the top**, one per line, like [Job Name] TAKEOFF or Estimator: [Estimator].
4. Type a **File name** for the CSV, like [Job Name] estimate.
5. Under **SECTIONS AND COLUMNS**:
   - Tick the sections to write. Untick the rest.
   - Type a section's name in the box beside it.
   - Tick the columns to write and type their headers.
   - Use ▲ and ▼ to change the order of sections and columns.
6. **PREVIEW** shows the open set's takeoff in the layout as you change it. With no set open, it says so.
7. Click **Save Layout**. It needs a name and at least one section ticked.

## Use it
1. Click **CSV** (Export CSV…). When you have layouts, a box asks which **Layout**: **Standard** or one of yours.
2. Fill in the boxes it asks for. [Job Name], [Job], [Set] and [Project] start as the set's name; [Date], [Time] and [Year] fill themselves in. A box left empty keeps its [word] in the file.
3. Click **Export**. The file name comes from the layout.

The last layout you used is picked next time.

## Sections
Sheets in the set, Schedules (every schedule as read), and for each plan view: Air devices, Air device totals, Duct runs, Duct by size, Fittings, VAV boxes and Rooms. Notes is what the reading noted about the set.

Sections are written in your order. A plan view's sections stay together under that plan view's name, where the first of them is in your list, in the order you gave them.

## Tips
- The window can Edit (or double-click a layout), Rename, Delete, Save a Copy, Bring In and, on the desktop, Open Folder.
- Up to 12 lines at the top are kept; empty ones are left out.
- On the desktop, layouts are files in Documents\AlmostCAD\Templates\Takeoff Exports.
- Your review is used, as in the standard CSV: edited values are in, rows left out are not.

## Where it is
{{ui:SEND}}

{{show:csv-layouts}}
