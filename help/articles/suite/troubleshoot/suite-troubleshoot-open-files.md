---
program: suite
area: Troubleshooting
kind: troubleshoot
keywords: [file won't open, double click does nothing, wrong program, ac3d won't open, jdcad old file, cannot open, drag and drop, file association, corrupt file, too large]
related: [suite-opening-files, suite-hub, suite-recovery, vec-open-with]
order: 100
---
# A file will not open

## Double-clicking does nothing, or the wrong program opens

- **A .ac3d or .jdcad file** should open in AlmostCAD. If Windows opens a different program, right-click the file, choose **Open with** > **Choose another app**, and pick AlmostCAD. Tick "Always use this app".
- **A .jdv drawing** should open in AlmostVector. If Windows opens a different program, use **Open with** the same way.
- **A .pdf, .svg or .dxf** does not open in AlmostCAD by double-click. AlmostCAD does not take over those file types. Right-click the file, choose **Open with** and pick AlmostCAD, or drag it onto the AlmostCAD icon or shortcut. You can also use **Open…** inside AlmostPDF, AlmostVector or AlmostTakeoff.
- **A file dropped on the AlmostCAD window** is not opened. Design files cannot be dropped on the window. Use {{key:Ctrl+O}}.

## It starts AlmostCAD, but the file does not appear

The file goes to the AlmostCAD window that is already open. If none is open, AlmostCAD starts and hands the file over once it is ready. Give it a moment on the loading screen. Then look at the tab: a PDF is in the AlmostPDF tab, an SVG, DXF or .jdv drawing is in the AlmostVector tab, a design in the AlmostCAD tab.

## Other things that go wrong

| It says | What it means |
| --- | --- |
| (file) is not a drawing set (PDF, DXF, DWG) or a building model (IFC, Revit) (AlmostTakeoff) | You dropped a file AlmostTakeoff does not open. It reads drawing sets (PDF, DXF, DWG) and building models (IFC, Revit). |
| Opens when the dialog is closed | A dialog is in the way. Close it. |
| (file) could not be written / opened: (reason) | The reason is in plain words: the folder does not exist, the file is open in another program, the disk is full, or AlmostCAD may not write there. Fix that and try again. |
| The recovered copy of (name) could not be read | The recovery copy is damaged. Use **Open Last Saved**. |
| The file is too large | AlmostCAD does not read a file over 512 MB. |
| The browser was not allowed to open (file) | Web version. See [The web version cannot save back to a file](help:suite-troubleshoot-web-save). |

## A file from a OneDrive folder

OneDrive and virus checkers sometimes hold a file open for a moment. AlmostCAD retries a save a few times. If a save still fails and says the file is open in another program, wait a few seconds and save again.

## Not sure it is the right kind of file

| File | Program |
| --- | --- |
| .ac3d, .jdcad | AlmostCAD |
| .pdf | AlmostPDF or AlmostTakeoff |
| .json takeoff | AlmostCAD TAKEOFF (Open Takeoff…) |
| .jdv | AlmostVector |
| .svg, .dxf | AlmostVector (Open with), or AlmostCAD (File > Insert for a .dxf) |
| .step | AlmostCAD (File > Insert) |

See [Opening files](help:suite-opening-files).
