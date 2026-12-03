---
program: suite
area: The hub
kind: guide
keywords: [new almosttakeoff, almosttakeoff preview, review file, answers beside the set, ocr, tesseract, scan, stroke text, notes on this set, preview, ai control, ai, almostvector tool, show me, recover, recovery, crash, unsaved work, measure, measuring, count, takeoff, totals, scale, sheet numbers, sheet titles, page labels, cloud+, cloudplus, revision delta, delta, symbols, fire damper, question status, set status, scale zone, viewport, re-measure, rescale, title block, bookmarks, sort pages, new almostpdf, new almostvector, try the new version, switch back, classic, avec, new engine, beta, almostcam, new almostcam engine, almostcam engine, no python]
related: [suite-ctrl-k, suite-hub, suite-opening-files]
order: 40
---
# Try the new AlmostPDF, AlmostVector and AlmostTakeoff (Preview)

New versions of AlmostPDF, AlmostVector and AlmostTakeoff are being built. Since 0.124.1 the new AlmostPDF and AlmostVector are the ones their tabs open, and since 0.126.0 the new AlmostTakeoff is too. Their tabs say **AlmostPDF (Preview)**, **AlmostVector (Preview)** and **AlmostTakeoff (Preview)**. The classic ones are one switch away while the new ones catch up.

## Switch back to the classic one

1. Open the AlmostPDF tab (or the AlmostVector or AlmostTakeoff tab).
2. Press {{key:Ctrl+K}} and type "classic".
3. Pick **Use the Classic AlmostPDF** (or **Use the Classic AlmostVector**, or **Use the Classic AlmostTakeoff**).
4. If you have unsaved work, you get the usual question: Save, Don't Save or Cancel. Cancel keeps you where you are. AlmostTakeoff asks nothing: its answers are already saved.

The tab closes and opens again on the classic one, and its tab says **AlmostPDF**, **AlmostVector** or **AlmostTakeoff**. The hub remembers your choice the next time you start it. Your choice for AlmostTakeoff is its own: choosing the classic AlmostPDF or AlmostVector does not change it.

## Switch to the new one again

Press {{key:Ctrl+K}} over the same tab and pick **Use the New AlmostPDF (Preview)** (or **Use the New AlmostVector (Preview)**, or **Use the New AlmostTakeoff (Preview)**). Only the command that applies is listed.

If this copy of AlmostCAD does not have the new one, the tab opens the classic one, and picking the new one says so: "The new AlmostPDF is not installed in this copy of AlmostCAD" (or AlmostVector, or AlmostTakeoff), and nothing changes.

## Saving in the new AlmostPDF

- Open a PDF from Home, the hub's Open or Open with, as always. A PDF you open with the program's own File › Open, or drop onto its page, counts the same.
- {{key:Ctrl+S}} saves back to the PDF you opened, with no question.
- Save As asks where with the hub's own Save box.
- The first time you save with File › Save clicked with the mouse, the Save box shows once, already filled in with the file you opened.

## Measuring in the new AlmostPDF

Open a PDF, then press {{key:Ctrl+K}} and type "measure". Pick **Measure distance**, **Measure perimeter**, **Measure area** or **Count**. **Set measurement scale** opens the same panel. You can also open the Tools panel, pick **All tools** and click **Measure objects**. If you do not see it in the list, click **View more**.

The panel has four tools for measuring: **Distance**, **Perimeter**, **Area** and **Count**. Under them are three shop markups: **Cloud with Note**, **Delta** and **Symbol** (see "Cloud with Note, revision deltas and symbols" below). The panel's hint tells you what to do.

- **Distance:** click the first point, then the second. The reading shows as soon as you click the second.
- **Perimeter and Area:** click each corner. Press {{key:Enter}} or double-click to finish. For an area, click the first point to close it.
- While you click: hold {{key:Shift}} to keep a line at 45 degrees, press {{key:Backspace}} to remove the last corner, and press {{key:Escape}} to cancel.
- Distances and perimeters are drawn in blue, and areas in green with a light green fill, the colors the classic AlmostPDF gives them.
- **Subject:** type a name such as SD-1 to group like things. **Snap to drawing** pulls the point to Endpoints, Midpoints, Intersections or Paths.

### Set the scale first

- Pick one from **Common scales**. The groups are Architectural (from 1/16" = 1'-0" up to 6" = 1'-0"), Engineering, Shop (full size, half size, 1:4, 1:8) and Metric.
- Or type one in **Drawing scale**, such as 1/4" = 1'-0" or 1:50.
- Or click **Calibrate from two points**, click both ends of something you know, and enter its real distance, such as 12'-0".
- **Apply to** takes **This page**, **All pages** or **Page range** (type pages such as 1-5, 8). Click **Apply scale**.
- **Show lengths in** takes **Feet and inches** or **Decimal units**. With feet and inches, **Precision** goes from 1/2" down to 1/64".

### Scale zones and re-measuring

A scale zone is a part of a sheet drawn at another scale, such as a detail or an enlarged plan.

- To add one, set **Apply to** to **This page** and untick **Entire page**. Type the zone's place and size under it (**X**, **Y**, **Width** and **Height**: X and Y are the box's top-left corner, counted from the top-left of the sheet as you see it, in points, 72 points to the inch). Type its name in **Viewport**, set its scale, and click **Apply scale**.
- Measurements you already made keep the scale they were measured at. To measure them again at the new scale, tick **Re-measure the measurements already in the zone** before you click **Apply scale**. For a whole page the box reads **Re-measure the measurements already on these pages**. The new scale and the re-measuring are one step: {{key:Ctrl+Z}} takes back both.
- Under **Apply scale** the panel lists the scale zones on the page you are looking at, each with its name and scale. Each zone has its own **Remove zone** button, followed by the zone's name: click it to take that zone off. The measurements made in it keep its scale.
- **Re-measure this page at its scales** measures again, at the page's own scale, the measurements that start outside its zones.

### Count

Pick **Count** and click each item. Each click adds a mark. Press {{key:Enter}} or {{key:Escape}} to finish the count. The next click starts a new one. Changing the subject, symbol, size or color also starts a new count. The panel shows "Count: " and the number so far.

Before you click, set the **Symbol** (Circle, Square, Check or Cross), the **Color** (Magenta, Blue, Green, Orange, Purple or Red), the **Size** and the **Subject**. A new count starts as a magenta circle.

### Cloud with Note, revision deltas and symbols

These three are drawn and saved the same way the classic AlmostPDF draws and saves them. Either one opens them as markups you can change.

- **Cloud with Note:** type its words in **Cloud with Note words**. Click round what the cloud marks. Click the first point, press {{key:Enter}} or double-click to close the cloud, then click beside it where its words go.
- **Delta:** type the revision number in **Revision**, then click where each revision delta goes.
- **Symbol:** pick one in **Symbol**: a supply diffuser, a return or exhaust grille, a linear slot diffuser, a fire, smoke or volume damper, an access door, a duct size tag, a thermostat, a duct smoke detector or turning vanes. Then click where each one goes. On a page with a scale, a diffuser, grille, damper, access door or turning vanes is drawn at its real size, so a 12" fire damper is 1/4" long on a 1/4" = 1'-0" sheet. A duct size tag, thermostat or duct smoke detector is always drawn at its size on the sheet, and so is any symbol on a page with no scale.

Each one you place is one step on the undo list.

To give a markup the Question status, click it to select it, right-click it and pick **Set status**, then **Question**. The list also has None, Accepted, Cancelled, Completed and Rejected.

### Markups made in one AlmostPDF, changed in the other

You can switch between the new and the classic AlmostPDF on the same drawing set. These markups open in either one as markups you can select, move and change:

- Rectangles, ellipses, lines and arrows, polylines, polygons and clouds.
- Pen and highlighter drawings, highlighted, struck-out, underlined and squiggly-underlined text, and notes.
- Distances, perimeters, areas and counts.
- Cloud with Note, revision deltas and symbols.

- Text boxes, callouts, the shop's stamps, Dimension, signatures, Replace Text, links and redaction marks.

A markup of these kinds that you change in the new AlmostPDF stays one the classic AlmostPDF can change, with your change in it. A markup the classic AlmostPDF made also stays its own after you change it in the new one.

A few are still not two-way. The classic AlmostPDF shows them and can delete them, but cannot change them:

- A typed or picture signature on a page that is turned.
- The caret of Replace Text. The struck-out words still change as the classic's own.
- A link to a file that the classic did not make, and a link that runs a go-to action instead of naming its place.
- A redaction mark over several lines. The classic marks one box at a time.

The classic Arc and QR Code markups are not in the new AlmostPDF yet.

### Stamps, Dimension and Export markups (CSV)

- **Add a stamp** starts with the shop's own stamps, under **SHOP**: APPROVED, APPROVED AS NOTED, REVISE & RESUBMIT, REJECTED, FIELD VERIFY, REVISED, AS-BUILT, FOR REVIEW, NOT FOR CONSTRUCTION, VOID, FABRICATED, INSTALLED and HOLD. Pick one, then click on the page.
- A stamp's second line is the name in capitals and the date for APPROVED, APPROVED AS NOTED, REVISE & RESUBMIT, REJECTED and AS-BUILT. REVISED, FOR REVIEW, FABRICATED, INSTALLED and HOLD show the date only. FIELD VERIFY, NOT FOR CONSTRUCTION and VOID have no second line.
- **Dimension** is one of the tools in the Measure panel, next to Cloud+, Delta and Symbol. Click the two points, then click where the dimension line goes. It shows the length at the page's scale, in feet and inches on a shop scale.
- **Export markups (CSV)…** is a button in the Measure panel, under Export Takeoff. It writes every markup on the file, one row each, with these columns: Page, Page label, Type, Subject, Comment, Text, Author, Created, Modified, Value, Length, Length unit, Area, Area unit, Count, Scale and Color. Lengths are in the scale's unit, feet on a feet-and-inches scale. Areas are in square feet on a feet-and-inches scale.

### Totals

Under the scale, the **Totals** table adds up your work. Pick **All pages** or **This page**. There is one row for each type and subject. A measurement row says how many it adds up, such as "Distance SD-1 ×3"; a count row reads like "Count SD-1". The total is on the right. A count total reads like "12 ea". An area's perimeter is on the line under its name. Click a row and the marks in it are selected on the page, and the view goes to its page.

### Save your work

- Pick **Export Takeoff…** to write a takeoff file. It is the same kind of takeoff file the classic AlmostPDF writes.
- Pick **Export measurements as CSV** for a spreadsheet file.
- Both ask where to save with the hub's Save box.
- Measurements and counts are saved inside the PDF when you save it, as standard markups: distances, perimeters and areas as measurement markups, a count as an ink markup. Other PDF programs show them. The classic AlmostPDF reads them back as its own measurements and counts: they are in its Measurements totals and its takeoff file, and you can change them there.

## Sheet numbers and titles in the new AlmostPDF

Open a drawing set, then press {{key:Ctrl+K}} and type "sheet". Pick **Sheet numbers and titles…**. The window stays open beside the page, so you can still see and scroll the set.

1. Under **Sheet number**, click **Pick the box on the page**, then drag a box around the sheet number in one title block. The group then says "Box set on page" and the page number.
2. If you want the titles too, do the same under **Sheet title (optional)**. **Clear the title box** takes it away again.
3. AlmostPDF reads the same spot on every page. A sheet of another size is read the same distance in from its nearest edges. While it works it says "Reading page" and how far it has got.
4. The table has one row for each page, with its sheet number and title. Type over anything that was read wrong. A page where nothing was read says "No sheet number read here": type one, or leave it empty and the page keeps the label it had (its page number, if it had no label).
5. Tick what to do with them:
   - **Page labels** (on to start with): the page list and Go To show M-101 instead of 1.
   - **A bookmark per sheet**: the document's bookmarks are replaced by one bookmark for each sheet that has a number or a title. Each bookmark reads the sheet number and its title.
   - **Sort the pages by sheet number**.
6. Click **Apply**. It is ready once at least one page has a sheet number. The page tells you how many pages got a sheet number. {{key:Ctrl+Z}} undoes all of it in one step.

Save the PDF to keep the labels, bookmarks and page order. The next time you open the window, the boxes you drew are still set.

The titles are kept on their pages, where the classic AlmostPDF keeps them too. The Pages panel shows each page by its label and title, such as "M-101 · FIRST FLOOR DUCTWORK".

The window reads the PDF's own text. A scanned page with no text gives nothing to read: type its number in the table.

## AI control of the new AlmostPDF

An AI app connected to AlmostCAD works the new AlmostPDF with the same requests it uses for the classic one. It can open a PDF it names, read the pages, their text and markups, find words, look at a page, add and change markups, set a markup's status, measure to scale, set a page's scale, add and remove scale zones, turn, insert, move, copy and delete pages, give a page its sheet number and title, export copies (a PDF, some of its pages, the markups as a CSV or an FDF file, the takeoff file) and undo.

- Everything it does shows in the tab. Each change is one step on the undo list, so {{key:Ctrl+Z}} takes it back. When it deletes several markups at once, or sets a status or a scale on several, each one is its own step.
- It places Cloud with Note markups, revision deltas and the shop's symbols the same way you do with the Measure panel's tools. Given a symbol's middle, it draws the symbol at its real size on a page with a scale (a duct size tag, thermostat or duct smoke detector is always drawn at its size on the sheet); given a box, it draws the symbol in that box. It can change the words of a Cloud with Note or a delta.
- The statuses it sets are Open, Question, Accepted, Rejected and Completed.
- When it sets a scale or adds a scale zone, the measurements already there keep their own scale, unless the AI app asks to re-measure them. Then the new scale and the re-measuring are one step.
- It will not give a page a sheet number another page already has.
- It saves over your PDF only when the AI app says you asked it to. An export writes a separate file. It will not replace a PDF that is open in AlmostPDF. It will not replace any other existing file either, unless the AI app says to replace it. The AI app is meant to ask you first, but AlmostCAD does not ask you itself.
- While a dialog is open in AlmostPDF, it waits before changing anything.
- The stamps it can place are the new AlmostPDF's own. Approved, Not Approved, Accepted, Rejected, Initial Here, Sign Here and Witness are yours to place.

It can give a measurement its own color, as in the classic AlmostPDF: a length, a polylength, an area or a count. Without one, a length is blue, an area green and a count magenta.

## AI control of the new AlmostVector

An AI app connected to AlmostCAD can draw shop parts in the new AlmostVector. It works only with the new one: over the classic AlmostVector it answers that you need to switch first ({{key:Ctrl+K}} over the AlmostVector tab, then **Use the New AlmostVector (Preview)**).

- It opens a drawing it names: an .avec drawing, an SVG or a DXF. A drawing you opened yourself is listed by name, but the AI app cannot read it or change it until it opens that drawing by its path.
- It measures in inches from the bottom-left corner of the drawing's first artboard, with up as up, the way a DXF export lays the drawing out.
- It can draw lines, arcs, circles, rectangles (with round corners), polygons and paths made of lines and true arcs. It can move, rotate, scale, offset, delete, duplicate and combine shapes, make and change layers, and add text. When it asks for the shapes' geometry, an arc comes back as an arc with its center and radius, and a circle as a circle.
- It can look at the artboard, or a part of it.
- It exports DXF, SVG, PDF and PNG files. Its DXF is in inches: one drawing unit is one inch, with the origin at the bottom-left corner of the first artboard. A circle on its own goes out as a true CIRCLE and an arc on its own as a true ARC. An arc inside a longer outline, such as a slot, is an exact arc segment of that outline's polyline.
- Everything it does shows in the tab. Each drawing or editing change is one step on the undo list, so {{key:Ctrl+Z}} takes it back.
- It saves over your drawing only when the AI app says you asked it to. A drawing that came from an SVG or DXF asks where to save, as it does for you.
- An export writes a separate file. It will not replace a drawing that is open in AlmostVector. It will not replace any other existing file either, unless the AI app says to replace it. The AI app is meant to ask you first, but AlmostCAD does not ask you itself.
- It closes a drawing only when it has no unsaved changes.

## Saving in the new AlmostVector

- New AlmostVector drawings are saved as **.avec** files.
- {{key:Ctrl+S}} on a .avec you opened saves back to it, with no question. That is so for a .avec you open with the program's own File › Open, or drop onto its page, too.
- A drawing you opened from an SVG or DXF asks where to save the drawing, and suggests the same name ending in .avec in the same folder. Your SVG or DXF is left as it was.
- Exports (DXF, SVG, PDF, PNG and the rest) ask where to save with the hub's Save box.
- If you open a .avec while the classic AlmostVector is in use, the hub asks: "Switch AlmostVector to the new one to open it?" Pick **Switch and Open**, or **Cancel** to open nothing.

## Inches, CAD readouts and true arcs in the new AlmostVector

- A new document, and a fresh set of preferences, use inches. In **Edit › Preferences… › Units**, **General** starts on Inches. A set of preferences that already chose Points keeps them. Stroke weights stay in points.
- The readouts count like CAD: zero at the bottom-left corner of the artboard, and Y goes up. The status bar, the Info and Transform panels and the X and Y boxes all read this way. The rulers do too, but for now a mark below the zero point shows no minus sign. A move up is a positive number.
- To change it, go to **Edit › Preferences… › Units** and use **Origin at Bottom Left, Y Up**. It is on to start with. Turn it off to count from the top-left corner with Y down.
- An arc stays a true arc in the drawing. A circle, a rounded corner and an arc segment keep it through moving, turning, scaling evenly and flipping, through Save and Open, Copy and Paste, and when Path Precision rounds the points.
- A DXF you open again gives you its circles and arcs as true arcs.
- Dragging one point or handle of an arc turns that piece into a plain curve, because you reshaped it. The SVG file still writes an arc as a curve.

## DXF for the plasma table in the new AlmostVector

The new AlmostVector writes a DXF your plasma table can cut as it comes out. A hole is one circle. A round corner is one arc. Nothing in the file is a spline.

### Get the file

1. Choose File › Export › Export As… and pick **DXF**.
2. To get one file for each artboard, turn on **Use Artboards**, then pick **All** or a **Range:**. The files are named with the artboard's name after yours. Without it, you get one file.
3. Click **Export…**, then pick where to save. The **DXF Options** dialog opens next. Its **Preset:** starts on **Plasma Table (lines and arcs, inches)** the first time. After that it starts on what you used last.
4. Click **Export**.

You can also pick **File › Export Selection…**. It writes only the art you have selected, and it skips the **Use Artboards** choice.

### What the Plasma Table file holds

- Lines, true arcs and circles. Nothing else. It is the old R12 kind of file, which almost any cutting program can read.
- Inches. One drawing unit is 1". Y goes up.
- The corner (0, 0) is the bottom-left corner of the first artboard. With **Use Artboards** on, each file starts at the bottom-left of its own artboard, and holds only the art over that artboard. With it off, art off the artboard is still in the file.
- A hole is one circle. A round corner is one arc. Any other curve becomes the fewest arcs that stay within the curve tolerance.
- Each path is cut once. A shape with a fill and a stroke gives one outline, not two.
- A layer you have hidden is left out of the file, so the table does not cut it.
- No hatches, no images and no text styles. Type is cut as outlines.

### The rows

- **Paths As:** starts on **Lines and Arcs (cutting tables)**. The next three rows work only with it, or with **Polylines with Arcs**.
- **Curve Tolerance:** starts at 0.001". It is how far an arc may stray from the curve you drew.
- **Close Gaps Under:** starts at 0.01". An open outline whose two ends are that close or closer is closed.
- **Cut, Mark and Bend Layers:** starts on. A path goes on the **CUT**, **MARK** or **BEND** layer by its color: red for cut, blue for mark, green for bend. A path of any other color that sits on a layer you named Cut, Mark or Bend goes with that layer. The names can be any case. "Cut lines" works too. Other paths stay on their own layers.

Open the **Shop Lines** swatches (Window › Swatch Libraries › Shop Lines). It has **Cut line**, **Mark line** and **Bend line** in the right colors, a **Note** color that goes on no shop layer, and the greys **Mild steel**, **Stainless** and **Aluminum**.

The dialog remembers what you chose for next time. It does not remember **Use Artboards**, the **Range:** or **Export Selected Art Only**. Those are asked fresh each export. **Export Selected Art Only** is off, and it can be turned on only when something is selected.

### The DXF report

When the file is written, the status bar says "Exported", the file's path and "with 1 note:", then the **DXF report**. With one file for each artboard it says "Exported" and how many files. If the export has a warning too, the warning is shown first: rest the pointer on the message to read every note. The report looks like this:

```
DXF report: 14 lines, 6 arcs, 1 circle; 3 outlines closed, 0 open; 1 gap closed; curves within 0.00071 in; 3 on CUT, 1 on MARK
```

It tells you how many lines, arcs and circles went in, how many outlines are closed and how many are open, how many gaps were closed, how far the arcs stray from your curves at the most, and how many paths went on each shop layer. The gap, curve and layer parts show only when there is something to say. Check that **0 open** is what you expect before you load the file at the table. With one file for each artboard, each file's report is one of the notes, and reports that read the same show once.

### Kerf and offsets

Object › Path › Offset Path… opens on **Round** joins and an offset of 1/8" the first time. After that it keeps what you last used. Round joins keep corners as true arcs. An offset of a hole is still one circle, so type half your kerf width in the offset (the offset is per side) and the hole stays a circle in the DXF. Round corners offset to round corners with the radius made larger or smaller by the offset.

### Pathfinder and Shape Builder

Pathfinder results and Shape Builder pieces come out of the DXF with their arcs. Punch a round hole through a plate and the hole is one circle. Join a square to a disc and the round end is arcs of that disc, not a pile of short lines.

### Sheet sizes

- File › New… (New Document) has a **Sheet Metal** tab: **Sheet 3 × 8 ft**, **Sheet 4 × 8 ft**, **Sheet 4 × 10 ft**, **Sheet 5 × 10 ft** and **Sheet 5 × 20 ft**.
- The **Print** tab has **ARCH C** (18" × 24") and **ARCH D** (24" × 36") after the paper sizes.


## AlmostCAM's new engine (preview)

AlmostCAM can run on a new engine that needs no Python. It shows the same AlmostCAM page and writes the same cut programs, DXF, labels and reports. It is a preview: the classic engine stays the default.

- To try it, open {{ui:File › Preferences… › Duct}}, set **AlmostCAM engine** to **New (preview)** and click **OK**. Close the AlmostCAM tab if it is open, then open AlmostCAM again. The tab reads **AlmostCAM (Preview)** while the new engine runs.
- To go back, set **AlmostCAM engine** to **Classic**, close the AlmostCAM tab and open it again.
- If **Classic** is picked but this PC has no classic AlmostCAM, the AlmostCAM tab starts the new engine by itself. That means no AlmostCAM folder and no classic program in the install, as on another PC that got AlmostCAD from the download page. The tab reads **AlmostCAM (Preview)**.
- Your files stay where they were. With your AlmostCAM folder on this PC, the new engine uses that folder's saved jobs, shop standards and out folder. If that folder has no page folder in it, the new engine skips it and uses its own. Without one, it keeps its files in AlmostCAD's settings folder and writes cut programs to Documents\AlmostCAM.
- If AlmostCAM is already running on this PC outside AlmostCAD, the tab uses that one, whichever engine is chosen.
- The choice shows only when your copy of AlmostCAD carries the new engine.
- One fitting to check by eye on the new engine for now: the offset reducing bend's end gore can come out with its curve cut as a few short line pieces fewer than the classic engine gives it.

## Show me and unsaved work in the new programs

- **Show me** in Help lights up the button in the new AlmostPDF and AlmostVector too: an orange ring around it and a note beside it. It goes away by itself after a few seconds, or when you click anywhere or press {{key:Escape}}. If the button is not on screen, the ring goes around its menu on the menu bar, and the note says "Click" the menu, then the command. If Show me cannot find that command in the new program, Help says so: "Show me can't point to" the command "in the new AlmostPDF yet" (or AlmostVector). A tool that lives inside one of the program's panels, such as Cloud with Note in the Measure panel, can be one of these.
- **Unsaved work is kept** the way the classic programs keep it. Every minute, a copy of each AlmostPDF document with unsaved changes, and of the AlmostVector drawing you are looking at, is put aside. Whenever you go to another tab, every changed one gets a copy. Saving it, or closing it, takes its copy away. Closing with **Don't Save** takes them all away.
- If AlmostCAD closes before you saved, the next time the new program starts it shows **RECOVER UNSAVED WORK**. For each file pick **Open Recovered** (your changes, still unsaved: save to keep them. A file that came from a PDF or .avec saves back to it; any other asks where), **Open Last Saved** (the file as you last saved it; the changes go; not for a file never saved) or **Discard**. **Later** keeps them for next time.
- The new AlmostPDF keeps its copies with the classic AlmostPDF's, so either one can open them.

## The new AlmostTakeoff

The new AlmostTakeoff reads a drawing set the same way: its sheets, its schedules and, on the plan views, the air devices, duct runs and boxes, with the rows still to check.

### Open a set

- Open a set from Home's recent rows or {{key:Ctrl+K}}'s recent files, as always.
- The program's own **Open…** asks with the hub's Open Drawing Set box.
- It reads PDF sets and DXF drawings. A DWG is turned into a DXF by the converter on this PC first.
- Building models open in it too: IFC files, and Revit files (.rvt). See **Building models** below.
- Two sets with the same name from two folders open side by side, each with its own answers.
- Drop a set (a PDF, DXF or DWG) or a building model on the tab, and it opens, as from Home. Its answers are kept beside it.
- While a set is being read, the status bar says how far it has got, with **Stop**. Click **Stop**, or press {{key:Esc}}, and the set is not opened. If it was being read again, it stays as it was.

### Several sets

Each set opens in a tab of its own, and so does each building model.

- **Previous Set** and **Next Set** (the arrows after the tabs), or {{key:Ctrl+PageUp}} and {{key:Ctrl+PageDown}}, show the tab before or after the one shown, round again at the ends.
- {{key:Ctrl+W}} closes the set (or model) shown, like the **x** on its tab. Its answers are already saved.
- Above the sheet list, **Drawing set** says the set's name, whether it is a DXF drawing or a DWG (and what converted it), and how many sheets it has. Point at it to see where the file is.

You can also press {{key:Ctrl+K}} and pick **Previous Set**, **Next Set**, **Close Set** or **Stop Reading**.

### Go through the rows

Under the sheet list, the new AlmostTakeoff lists what it read, as the classic one does:

- **To check** comes first: every row the reading marked to check, with how many are still to check.
- **Changes**, after you compare the set with an earlier one (see **Compare with an earlier set** below).
- **Found on the schedules**: each schedule read, with its rows.
- **Found on the plans**: Air devices, Duct runs, VAV boxes, Rooms, Dampers & access and Legend symbols, as the set has them.
- **Characters**: **Not read** (characters no font names) and **From the library** (characters the glyph library read), when the set has them.
- **Done by AI**, when AI has worked on the set: each list with how many of its rows an AI app changed through AI control, or that hold values from **Ask AI** or **AI Fill** you have not accepted or fixed yourself yet. Click one to show that list with only those rows.

Each list says how many rows it has, and how many are still to check. Click a list to show its rows on the right, as a table: a column for each of the list's values and a **State** column. Click a column's heading to sort the rows by it, and click it again to sort the other way. A list over several sheets shows the rows of the sheet you are looking at first. When AI did something in the list, tick **Only what AI did** above the table to show only those rows. The **State** column says **AI** beside them.

To look at a row, click it in the table, or click it on the sheet. The row is picked: it is outlined on the sheet, highlighted in the table, and its card, with its values and its buttons, is under the table. Clicking it in the table also shows it on its sheet. Clicking the sheet where there is no row lets go of the one picked. **To check** shows each of its rows with its card and buttons.

- **Next to Check** on the toolbar, or {{key:N}}, goes to the next row still to check, through every list, and shows it on its sheet. {{key:Shift+N}} goes to the one before.
- A row's card has its own buttons: **Accept**, **Fix**, **Ask AI…** (on a row with a place on its sheet), **Leave out** and **Show**, and **Use the Reading** once you have answered it. Use the Reading takes your answer back.
- Right-click the row's name on its card for **Accept**, **Fix…**, **Ask AI…**, **Show** and **Use the Reading**, each when it applies. **Leave out** is only on the card.
- {{key:A}} accepts the picked row, and {{key:F2}} opens its value to fix. When the row was to check, Accept goes on to the next one to check. After the last one, the status bar says "That was the last one to check".

The sheet list's **Check** column has a dot for each sheet and how many of its rows are still to check. The dot is green for a sheet read with nothing to check, orange for a sheet with rows to check or characters not read, and gray for a sheet not read for the takeoff. Point at a sheet's title to see why no plan view of it was read, and the plans you marked on it.

The line at the bottom of the sheet says the sheet's number and title, or the row outlined. When a schedule's list is shown, its table is outlined on its sheet and the line says to pick a row to outline it.

A character in **Not read** is learned, not accepted. Click **Fix**, type the character it is, and click **Save**. The glyph library learns it: it is the same library the classic AlmostTakeoff teaches. Then click **Read Again** on the toolbar, and the set is read again with that character on every sheet. The row moves to **From the library**. If it was taught wrong, click **Forget** on its row there: the library forgets it and the set is read again.

### Ask AI and AI Fill

The AI on this PC (LM Studio, set up in **Preferences > Local AI**) can read a row for you from a picture of its sheet, as in the classic AlmostTakeoff. It reads one row at a time and never counts. Its answer is only a suggestion: it goes in the row when you use it, and the row stays to check until you **Accept** it. Nothing of the drawing leaves this PC or the shop's network.

**Ask AI…** (on the toolbar, on a row's card, or on the row's right-click) opens for the row you picked:

- The picture the AI is shown: the sheet around the row, with the row outlined in orange.
- The questions and answers so far for this row. A new question goes with the earlier ones, so you can ask a follow-up.
- **Model**: the models loaded in LM Studio. Text embedding models are left out (they cannot read a picture). The line under it says where the server is and how many models it has, or why it did not answer.
- **Your question** starts as the question for this kind of row, or as the last question you asked about this row. Change it if you like.

Click **Ask**. The answer comes in as the model writes it. Then click **Use This Answer** to put its values in the row, or **Ask Again**. Values that do not read (a number where a number goes, a size, a system, a type on the schedule) are left out, and a note says which. **Start Over** forgets the earlier questions and answers for the row, once you confirm. **Server…** sets where the AI server answers: the port of LM Studio on this PC, or machine:port for a server on the shop's network, such as 192.168.1.20:1234. An address out on the internet is refused. **Stop**, or {{key:Esc}}, stops a question: what the model wrote so far is kept, marked "stopped".

**AI Fill…** on the toolbar opens a window for the sheet you are looking at. Pick what to do (each choice says how many rows it covers), check the **Model**, and click **Start**:

- **Fill the rows still to check on this sheet** (the window gives the count): the AI reads each one from its own picture and fills in what it can. The status bar then says how many rows it filled, how many it left blank, and how many it skipped (no picture of the row, or no answer). Check them, then Accept.
- **Score it on the rows you corrected yourself (every sheet)** (the window gives the count; it starts on this choice when nothing is left to check): the AI is asked the rows you fixed by hand, with what the reading read (never your answer), and the **AI Score** window shows how many of your corrected values it got right, value by value. **Keep This Score** keeps it with the Local AI settings, where **Preferences > Local AI** shows it. When most come out right, AI Fill is worth running on your sets.
- **Stop**, or {{key:Esc}}, stops it. Stopping a fill keeps the rows done so far. Stopping a score keeps nothing.

The model you pick is remembered for the next time, unless **Preferences > Local AI** names a model that is loaded: that one comes first. You can also press {{key:Ctrl+K}} and pick **Ask AI** or **AI Fill**.

### Read a duct plan the reading missed

A plan whose scale was not read (or a plan the reading did not take as one) can be marked by hand, as in the classic AlmostTakeoff:

1. Click **Read a Duct Plan…** on the toolbar. It shows the sheet you are looking at when it is a plan sheet, or a sheet whose plan the reading says it missed (point at its title in the sheet list to see why). Otherwise it shows the first sheet like that, whole.
2. Drag a box around the duct plan: its drawing, not the title block. {{key:Esc}} cancels.
3. Give the plan a **Name** and pick its **Scale**, from 1/16" = 1'-0" to 1/2" = 1'-0". The name starts as the title of a plan drawn inside the box (else the sheet's title), and the scale as the one read inside the box (else 1/8" = 1'-0"); the line under the scale says which scale was read there, if any.
4. Click **Read It**. The set is read again, and what is inside the box is read as one duct plan at that scale, in place of any plan read there before.

The box stays on the sheet, dashed, with the plan's name and scale. Your plans are kept with your answers beside the set, so **Read Again** and the next opening read them the same, and **Notes on this set** says which plans were read as you marked them. Undo does not take a plan away.

Right-click inside the box for **Change "<name>"…** (a new name or scale: **Read It Again**) or **Stop Reading "<name>"** (the sheet is read as the reading reads it), and **Read a Duct Plan Here…** under them. Right-click anywhere else on the sheet for **Read a Duct Plan Here…** alone, or right-click a sheet in the sheet list for **Read a Duct Plan…**. You can also press {{key:Ctrl+K}} and pick **Read a Duct Plan**.

### The sheet in layers

On a plan sheet, **Layers** under the lists sorts every line and word of the sheet into what it is: ductwork by system, the lines not read as a run, air devices, equipment, tags and labels, text, dimensions, grids, the architecture, hatches and the sheet's own frame.

- **Show as layers** draws the sheet from its own lines and words: a dashed line with its own dashes, filled shapes filled as drawn, and each word along its line, as wide as it is on the sheet, in a plain or a fixed-width face like its own. Each layer has a box and how many lines and words it holds: clear a box and that layer is gone from the sheet. Click **-** beside a layer to fold the layers under it, and **+** to show them again.
- **Color by layer** colors every line and word by its layer.
- **Show All**, there once Show as layers is on, shows every layer again. Next to it, a line says how many lines and words were sorted by what was read and how many by their pen and shape (and how many by the PDF's own layers, when it has them).
- With **Show as layers** on, a click on the sheet names the line or word under it, in the line at the bottom of the sheet, and outlines it. Its layer is highlighted in the list.
- Right-click a line or word for **Hide <layer>**, **Mark As…** (put it in another layer: your word over the reading's, kept with your answers) and **Show All Layers**.

Show as layers, Color by layer, the layers you hide and the lines you mark are kept with your answers beside the set. You can also press {{key:Ctrl+K}} and pick **Show as Layers**, **Color by Layer** or **Show All Layers**.

### Compare with an earlier set

When a revised set comes (an addendum, a reissue), open it and click **Compare With Earlier Set…** on the toolbar, then pick the earlier set of the job, the one your takeoff was made from. The new AlmostTakeoff reads it and lists what changed in **Changes**:

- sheets new, gone or retitled;
- schedule rows new, gone or with other values (each cell by its column's heading);
- on each plan view read in both sets: duct lines new, gone, resized, longer or shorter, moved over, or of another system; VAV boxes new, gone or moved; air devices new, gone, or of another type, CFM or system. Duct lines and air devices are matched by where they are on the sheet, not by their names.

The status bar says what it found, such as "Since Sample Set.pdf: 3 new, 1 gone, 1 resized, 2 changed". Each change is a row to check, outlined on the revised set's sheet; accept it when you have dealt with it. **Read Again** keeps the changes. **Export Changes CSV** on the toolbar (there once a compare has found a change) saves them with the hub's Save box, named after the set with **changes.csv**, with the columns Change, What, Sheet, View and Details. You can also press {{key:Ctrl+K}} and pick **Compare With Earlier Set** or **Export Changes CSV**.

### Send to AlmostCAD

**Send to AlmostCAD** on the toolbar sends the sheet you are looking at to AlmostCAD's TAKEOFF, which builds it in 3D and checks it there, the way the classic AlmostTakeoff's **To AlmostCAD TAKEOFF** does. The takeoff file is saved beside the set first (in Documents, if the set's folder cannot be written; the DXF's PDF below goes with it). The button is grayed out on a sheet with no plan view read. You can also press {{key:Ctrl+K}} and pick **Send to AlmostCAD**.

A DXF drawing's takeoff lies on the PDF its sheets were plotted as: that PDF is saved beside the takeoff too, named after the drawing with **(from DXF)**, such as Sample Set (from DXF).pdf, and TAKEOFF opens it under the takeoff.

### Send to AlmostCAM

**Send to AlmostCAM** on the toolbar sends the sheet you are looking at to AlmostCAM, the way the classic AlmostTakeoff sends it. AlmostCAD makes the job from the sheet's takeoff, starts AlmostCAM if it is not running, and AlmostCAM opens the job. The job is named after the set and the sheet, such as Sample Set M-101 HVAC - FLOOR PLAN; with **All sheets** it is named after the set alone.

- The arrow beside the button has **This sheet** and **All sheets**. All sheets sends every sheet with duct runs as one job, each piece's name starting with its sheet's number.
- A sheet with no duct run in its takeoff is not sent: a note says there is nothing to cut.
- If AlmostCAM does not take the job, a note says why, and the job is saved as a file beside the set (or in Documents, if the set's folder cannot be written). Open it in AlmostCAM with **FILE > IMPORT**.
- You can also press {{key:Ctrl+K}} and pick **Send to AlmostCAM**.

### Building models

Open an IFC file, or a Revit file (.rvt), the same ways you open a set. AlmostCAD's Revit reader reads a Revit file first. The model opens in a tab of its own, with:

- A line saying what it was read from: the IFC model and its version, or the Revit file. For a Revit file it also says how many ducts came in at their Revit size.
- Its levels, with how many duct lines, air devices, VAV boxes and units each one has.
- The level you click, drawn from above: each duct line at its width, supply, return and exhaust each in its own color, the boxes, units and air devices, and each runout from its tap to its air device. Point at a piece to see its name, and the size of a duct.
- **Notes** on the right, when the reading has something to say, such as ducts a .rvt file gives only as boxes.

Each level has three buttons:

- **To AlmostCAD** sends the level's takeoff to AlmostCAD's TAKEOFF, which builds it in 3D and checks it there.
- **To AlmostCAM** sends the level's job to AlmostCAM.
- **CSV** saves the level's takeoff with the hub's Save box: its duct lines piece by piece with their lengths, then its air devices, VAV boxes and units.

A model's duct is already exact, so a model has no rows to check. The rooms in the model go with each level's takeoff. A file with no duct in it does not open: a note says so.

### Scans and text drawn as lines (OCR)

Sheets that are scans, or whose text is drawn as lines, are read with OCR: AlmostCAD runs Tesseract, which comes with it, on them. It takes longer than a sheet with real text. The sheet list's **Notes** column then says **OCR** or **Scan**. Point at it to read the whole note.

If this copy of AlmostCAD has no Tesseract, those sheets say **No OCR** (or **Scan**), and the classic AlmostTakeoff reads them. The web version cannot run OCR.

### Notes on a set

What the reading says about a set is under the sheet list, in **Notes on this set**: which sheets were read by OCR or still need it, a scan's limits, a sheet drawn turned on its page, a text layer that did not match the letters drawn. A sheet with something to say has one word in the sheet list's **Notes** column. Point at it to read the note.

### Your answers are saved as you go

- What you accept, fix or leave out is written at once to a file beside the set. Its name is the set's file name with **.review.json** added, such as Sample Set.pdf.review.json.
- There is nothing to save, so closing the tab, or AlmostCAD, asks no question.
- The next time you open the set, your answers come back from that file.
- The first time you open a set in the new AlmostTakeoff, it starts from the answers the classic AlmostTakeoff kept for it, if the set has not changed since.
- If the set's folder cannot be written, the answers are kept in AlmostTakeoff's own settings instead, and a note says so.

### Exports

**Export CSV**, **Export for AlmostCAD** and **Export takeoff JSON** ask where to save with the hub's Save box. It opens in the set's folder. You can run them from the program's toolbar or from {{key:Ctrl+K}}.

**Export Layouts…** on the toolbar keeps CSV layouts of your own, the same ones the classic AlmostTakeoff keeps (in Documents\AlmostCAD\Templates\Takeoff Exports). Click **New Layout…**, or **Edit…** beside one:

- **Name** and **Description**.
- **Lines at the top**: one line each. Write [Job Name], [Estimator], [Date] or any [Word] in brackets: each one is asked for at each export. [Job Name] starts with the set's name and [Date] with today's date.
- **File name**: the CSV's name, with the same fill-ins.
- The sections (sheets, schedules, air devices, their totals, duct runs, duct by size, fittings, VAV boxes, rooms, notes): tick the ones to write, rename them, and move them with **Up** and **Down**. Under each section ticked, tick its columns, rename them and move them the same way. Schedules and Notes have no columns to pick: each schedule keeps its own.
- **PREVIEW** shows the open set's takeoff in the layout as you change it.

Click **Save Layout**. **Delete** takes a layout away. Once you have a layout, **Export CSV** asks which **Layout** to write (**Standard** writes every section, as AlmostTakeoff writes it) and the fill-ins it asks for, then **Export**.

### AI control of the new AlmostTakeoff

An AI app connected to AlmostCAD works the new AlmostTakeoff with the same requests it uses for the classic one:

- It opens a set it names, reads it, lists the sheets, the takeoff lists and their rows, and the rows still to check.
- It looks at a sheet, accepts, fixes or leaves out rows, and takes its own changes back.
- It exports the CSV or a sheet's takeoff file to a path. It does not write over an existing file unless the AI app says to replace it. The AI app is meant to ask you first, but AlmostCAD does not ask you itself.
- It sends a sheet to AlmostCAD's TAKEOFF, and a sheet (or all sheets) to AlmostCAM.
- Its answers are saved beside the set as it goes, like yours.

It can stop a reading part way: the set is not opened, as with **Stop**. An answer it gives is marked as AI's until you accept it; one you give with the row's own **Accept** is yours.

**Show me** in Help lights up the new AlmostTakeoff's buttons too: the toolbar's Open…, Read Again, Read a Duct Plan…, Compare With Earlier Set…, Next to Check, Export CSV, Export Layouts…, Export Changes CSV (once a compare has found a change), Send to AlmostCAD, Send to AlmostCAM, Ask AI…, AI Fill…, the Previous Set and Next Set arrows, and a row's own **Accept**, **Fix** (Help's Edit…) and **Ask AI…**. For a row's button it lights the row you picked, and scrolls to that row first if it is out of sight. With no row picked, it lights the first row to check on screen; in a table, pick a row first. When Show me cannot point to a command, Help says so, by the command's name. **Close Set** has no button (use {{key:Ctrl+W}} or the tab's **x**), so Show me says it is not on screen.

**F1** over the new AlmostTakeoff opens Help on what the pointer is over, as over the classic one: over a button (the toolbar's, a row's own, the arrows after the tabs), that command's page. Over the sheet, the lists or the sheet list, Help opens on its home page with the pages about that part first: **In READ** over the sheet list and the notes, **In REVIEW** over the rest.
