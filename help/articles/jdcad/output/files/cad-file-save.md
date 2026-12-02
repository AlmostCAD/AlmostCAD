---
program: jdcad
area: DESIGN
kind: command
commands: [file.save]
keywords: [save file, ctrl s, save design, store, keep]
related: [cad-file-saveas, cad-guide-files, cad-guide-files-recovery]
order: 30
---
# Save

Save writes the design to its file.

## How to use it
1. Choose **File > Save**, press {{key:Ctrl+S}}, or click the disk icon in the app bar.
2. A message shows "Saved".

A design that has never been saved has no file yet, so Save works like [Save As…](cmd:file.saveAs) and asks where to put it.

## What it saves
Everything in the design: the model and its history, the drawings and their sheets, the scene settings, and the names and colors. It does not save your preferences, your shop machine layout or your logo. Those stay on the PC.

## Tips
- Save often. A save also removes the recovery copy AlmostCAD keeps while you work.
- A design opened from an older .jdcad file saves back to that .jdcad file. Use [Save As…](cmd:file.saveAs) to start an .ac3d.
- A star (*) after the design's name in the tab and the window title means there are unsaved changes.

## Where it is
{{ui:File menu › Save}} · key {{key:Ctrl+S}} · the disk icon in the app bar

{{show:file.save}}
