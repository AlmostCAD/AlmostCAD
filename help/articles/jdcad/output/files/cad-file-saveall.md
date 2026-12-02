---
program: jdcad
area: DESIGN
kind: command
commands: [file.saveAll]
keywords: [save all, save every design, save all tabs, save everything, unsaved designs, several designs]
related: [cad-guide-several-designs, cad-file-save, cad-file-saveas, cad-file-closeall]
order: 32
---
# Save All

Save All saves every open design that has unsaved changes, not only the one you see.

## How to use it
1. Open the **File** menu and choose **Save All**.
2. Each design with a star (*) on its tab is saved to its own file, in the order of the tabs.
3. A design that was never saved asks where to save it, the same as Save As.
4. A message says "Saved" for one design, or how many were saved ("2 designs saved").

If you cancel the save box of a design that was never saved, Save All stops there. The designs after it are not saved.

## Tips
- **Save All** is grayed when no open design has unsaved changes.
- Each saved design's recovery copy is removed, the same as with **Save**.
- When you close the AlmostCAD window and choose **Save**, it saves all your unsaved designs the same way.

## Where it is
{{ui:File menu › Save All}}

{{show:file.saveAll}}
