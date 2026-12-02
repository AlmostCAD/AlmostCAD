---
program: suite
area: The hub
kind: guide
keywords: [almostvector, jdv, svg, dxf, open file, double click, explorer, file association, ac3d, jdcad, pdf, drag and drop, drop a pdf, open with, recent files, old jdcad files, takeoff json]
related: [suite-hub, suite-recovery, suite-troubleshoot-open-files, vec-getting-started]
order: 20
---
# Opening files

Each kind of file opens in the program that knows it. You can open a file from Windows Explorer or from inside a program.

## From Windows Explorer

1. Double-click a **.ac3d** design, or an older **.jdcad** design. It opens in the AlmostCAD tab.
2. Double-click a **.jdv** drawing. It opens in the AlmostVector tab.
3. To open a **.pdf**, **.svg** or **.dxf** here, right-click the file, choose **Open with** and pick AlmostCAD. A PDF opens in the AlmostPDF tab. An SVG or DXF opens in the AlmostVector tab. You can also drag the file onto the AlmostCAD icon or shortcut.

If AlmostCAD is already running, the file goes to the window you have open: a design opens in a tab of its own in AlmostCAD (one already open comes up). It does not start a second copy. If you hand over several files at once, each goes to its own program and the tab for the first file shows.

> Note: AlmostCAD sets itself up to open `.ac3d`, `.jdcad` and `.jdv` files by double-click. For `.pdf`, `.svg` and `.dxf` it only appears in the **Open with** list. Those files keep opening in the program Windows already uses for them, unless you pick AlmostCAD as above.

## Which file goes where

| File | Opens in | Notes |
| --- | --- | --- |
| .ac3d | AlmostCAD | The design file new designs save as. |
| .jdcad | AlmostCAD | Designs from before the name change. Save writes back to the same .jdcad file. Save As gives you a .ac3d. |
| .pdf | AlmostPDF, or AlmostTakeoff | AlmostPDF for viewing and markup. AlmostTakeoff reads a drawing set into a takeoff. |
| .jdv | AlmostVector | AlmostVector's own drawing file. |
| .svg, .dxf | AlmostVector | Drawings AlmostVector opens. |
| .json takeoff | AlmostCAD TAKEOFF | The takeoff AlmostTakeoff writes. Open it with **Open Takeoff…** in the TAKEOFF workspace. |

## From inside a program

- **AlmostCAD**: {{key:Ctrl+O}} or File > **Open…**. The list offers `.ac3d` and `.jdcad`. File > **Open Recent** lists your last designs. You can also bring in a STEP or DXF with File > **Insert**, or drag a design onto the AlmostCAD window.
- **AlmostPDF**: {{key:Ctrl+O}} or File > **Open…**. You can also drop a PDF onto its page.
- **AlmostVector**: {{key:Ctrl+O}} or File > **Open…**. File > **Open Recent** lists your last drawings. See [Opening files from your folders](help:vec-open-with).
- **AlmostTakeoff**: {{key:Ctrl+O}} or **Open Drawing Set…**. You can also drop a PDF onto its page. Every set opens in a tab of its own.
- **Home**: the file list shows your recent files, or the files in a folder you added, each with its program. Click one to open it in that program. **Open** and **Import** on Home pick a file for you.
- **Ctrl+K**: type part of a file name. Recent files show under **Open Recent**. See [Ctrl+K command search](help:suite-ctrl-k).

> Note: A design file dropped onto the AlmostCAD window opens in a tab of its own. Other kinds of file (a PDF, an SVG) are opened with Open, or from Explorer.

## If it will not open

See [A file will not open](help:suite-troubleshoot-open-files).
