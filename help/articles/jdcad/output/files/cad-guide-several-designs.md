---
program: jdcad
kind: guide
commands: [file.new, file.open, file.close, file.closeAll, file.next, file.previous, file.saveAll]
keywords: [several designs, more than one design, tabs, design tabs, switch designs, open two files, multiple files, drawing tab, close tab, plus tab, rebuilding]
related: [cad-file-new, cad-file-open, cad-file-close, cad-file-closeall, cad-file-next, cad-file-previous, cad-file-saveall, cad-guide-files, cad-guide-files-recovery]
order: 2
---
# Working with several designs

AlmostCAD can have several designs open at once. Each design has a tab in AlmostCAD's bar, at the top beside the Save, Undo and Redo buttons. Each open drawing of a design has its own tab right after its design, named "(design) - (drawing)".

## Open more designs
- [New Design](cmd:file.new) ({{key:Ctrl+Shift+N}}), or the **+** at the end of the tabs, starts a new design in a tab of its own.
- [Open…](cmd:file.open) ({{key:Ctrl+O}}), **File > Open Recent**, **New from Template…**, a design double-clicked in Windows Explorer and a design file dragged onto the AlmostCAD window each open in a tab of their own.
- A design that is already open is not opened twice: its tab comes up and a message says "(name) is open".
- When the only tab is a new, empty Untitled that you never changed or saved, the design you open takes its place.
- AlmostCAD designs (.ac3d, .jdcad) open by dragging them onto the window, and so do STEP, IGES, BREP, STL, OBJ and 3MF files: each opens as a new design holding it. Any other file gets the message "AlmostCAD opens designs (.ac3d, .jdcad), STEP, IGES, BREP, STL, OBJ and 3MF files".

## Move between them
- Click a tab to show it. A drawing tab shows that design and that drawing.
- {{key:Ctrl+PageDown}} ([Next Tab](cmd:file.next)) and {{key:Ctrl+PageUp}} ([Previous Tab](cmd:file.previous)) go along the tabs.
- Point at a tab to see its full name and its file ("Not saved yet" for a design that has none). Long names are cut short on the tab.
- A star (*) after a design's name means it has unsaved changes. Its drawing tabs show the star too. The window title is the name of the tab you see.

## What each design keeps
Each design keeps its own:
- undo and redo history, and its unsaved mark
- workspace (DESIGN, DRAWING, TAKEOFF ...) and ribbon tab
- view (camera), active component and timeline marker
- open folders in the browser
- drawing and sheet it showed

Before another tab comes up, a command that is running is cancelled and a sketch that is open is finished, the same as **Finish Sketch**. What is picked is cleared.

The geometry engine builds one design at a time, so a design is built again when its tab comes up. Its parts show at once as you left them. While it is built the hint says "Rebuilding (name)…" and the ribbon, the browser and the view wait until it is done. A big design takes a second or two.

## Close
- The **x** on a tab, a middle-click on a tab, or {{key:Ctrl+W}} ([Close Tab](cmd:file.close)) closes it. A design closes with its drawing tabs. A drawing tab closes only that drawing.
- A design with unsaved changes asks once: "Save changes to "(name)"?" with **Save**, **Don't Save** and **Cancel**.
- [Close All Designs](cmd:file.closeAll) closes them all, asking for each unsaved one.
- Closing the last tab leaves a new, empty design.
- [Save All](cmd:file.saveAll) saves every design with unsaved changes.

## Closing the window
When you close the AlmostCAD tab or the window, one question lists every design with unsaved changes: "Save changes to 2 designs?" with the names under it. **Save** saves all of them. A design never saved asks where to save it, and **Cancel** in that box keeps the window open.

## If AlmostCAD stops
Each open design with unsaved changes keeps its own recovery copy. When AlmostCAD starts again, **Open Recovered** brings each one back in a tab of its own. See [Recover unsaved work](help:cad-guide-files-recovery).

## Tips
- In the web version the browser keeps {{key:Ctrl+W}}, {{key:Ctrl+PageDown}} and {{key:Ctrl+PageUp}} for its own tabs. Use the File menu there.
- Copy and Paste work between the open designs: copy in one tab, paste in another.
