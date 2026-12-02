---
id: vec-guide-files
title: New, open, save and recent files
program: jdvector
area: File menu
kind: guide
commands: [file.new, file.open, file.openRecent, file.save, file.saveAs, file.saveAll, file.close, file.closeAll, file.setup]
keywords: [jdv, new, open, save, save as, recent, document setup, artboard, sheet size, unsaved changes, file format]
related: [vec-guide-several-drawings, vec-file-saveall, vec-file-close, vec-file-closeall, vec-open-with, vec-recovery, vec-guide-place, vec-guide-export, suite-opening-files]
order: 40
summary: Start a drawing, save it as a .jdv file, reopen it, and set the artboard size.
---
# New, open, save and recent files

## The .jdv file
A .jdv file is AlmostVector's own drawing. It keeps everything: layers, groups, guides and live shapes you can still change. Save to .jdv while you work. Export to SVG, DXF, PDF or PNG when you need to hand the drawing to something else. See [Export](help:vec-guide-export).

## New…
[New…](cmd:file.new) ({{key:Ctrl+N}}). Type a **Name**. Pick a **Size** from the list: **Paper** (Letter, Legal, Tabloid, ARCH C, ARCH D) or **Sheet metal** (3' x 8', 4' x 8', 4' x 10', 5' x 10' and 5' x 20' sheets), or type the **Width x Height** (the list then says **Custom**). **Swap** trades width and height. Click **Create**. The new tab starts on Untitled, 11 x 8 1/2.

## Open…
[Open…](cmd:file.open) ({{key:Ctrl+O}}) opens .jdv, .svg and .dxf files. A .jdv opens as itself. An SVG or DXF opens as a **new unsaved drawing** named after the file, so Save asks where to put it. See [Open and place SVG and DXF files](help:vec-guide-place).

Each file opens in its own tab, and you can pick several at once. A file that is already open comes up instead of opening twice. See [Working with several drawings](help:vec-guide-several-drawings).

[Open Recent](cmd:file.openRecent) lists your last files (up to 15). **Clear Recent Files** at the bottom empties the list.

## Save and Save As
- [Save](cmd:file.save) ({{key:Ctrl+S}}) writes the file. The first time it asks for a name and folder. A toast says "Drawing saved: " and the path.
- [Save As…](cmd:file.saveAs) ({{key:Ctrl+Shift+S}}) saves under another name.
- [Save All](cmd:file.saveAll) saves every drawing with unsaved changes.
- [Close](cmd:file.close) ({{key:Ctrl+W}}) closes the tab you see. [Close All](cmd:file.closeAll) closes every drawing.
- Closing a drawing with changes asks "Save changes to (name)?" with **Save**, **Don't Save** and **Cancel**.

## Document Setup…
[Document Setup…](cmd:file.setup) ({{key:Ctrl+Alt+P}}) changes the artboard's name and size. The artboard's bottom-left corner stays where it is and nothing you drew moves. It is one undo step.

## The artboard
The artboard is the sheet. Its bottom-left corner is the 0, 0 of the DXF you export. It has no effect on what you can draw outside it.
