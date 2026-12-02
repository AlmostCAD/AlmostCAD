---
id: vec-guide-several-drawings
title: Working with several drawings
program: jdvector
area: Files
kind: guide
commands: [file.new, file.open, file.close, file.closeAll, file.saveAll, window.nextDrawing, window.prevDrawing]
keywords: [tabs, several drawings, multiple files, switch drawing, close tab, save all, drawing tabs, open two drawings, already open]
related: [vec-guide-files, vec-file-close, vec-file-closeall, vec-file-saveall, vec-window-next-drawing, vec-window-previous-drawing, vec-recovery, vec-open-with]
order: 41
summary: Keep several drawings open at once, a tab each, and move between them, save them and close them.
---
# Working with several drawings

Every open drawing has a tab in the bar under the menu names. Click a tab to bring that drawing up. AlmostCAD's own tabs at the top of the window still switch between programs; these tabs switch between drawings in AlmostVector.

## What a tab shows
- The drawing's name. A long name is cut with "…"; point at the tab to see the full file path (or the name, for a drawing that was never saved).
- An orange dot when the drawing has unsaved changes.
- An x to close it. A middle-click on the tab closes it too.
- The **+** at the end of the bar is [New…](cmd:file.new).

The window title shows the drawing that is up.

## Opening more drawings
- [New…](cmd:file.new) adds a tab. It asks nothing about the drawings already open.
- [Open…](cmd:file.open) lets you pick several files at once. Each opens in its own tab.
- [Open Recent](cmd:file.openRecent), a file dropped on the window (several at once is fine), a double-click in your folders and Open with from AlmostCAD each add a tab too.
- A file that is already open is not opened again: its tab comes up, with any unsaved changes it has.
- If the only drawing is an empty new Untitled that was never changed, the file opens in its place instead of beside it.

## What each drawing keeps
Each drawing has its own undo steps, selection, zoom and position, artboards, layers (with which ones are folded), guides and isolated group. Switching never undoes or mixes anything. Preferences, the panels, the tool and Outline view are shared.

## Moving between drawings
- Click a tab.
- {{key:Ctrl+PgDn}} is [Next Drawing](cmd:window.nextDrawing) and {{key:Ctrl+PgUp}} is [Previous Drawing](cmd:window.prevDrawing). They go round at the ends.

## Saving
- [Save](cmd:file.save) and [Save As…](cmd:file.saveAs) work on the drawing that is up.
- [Save All](cmd:file.saveAll) saves every unsaved drawing. A drawing with no file yet opens the Save box.

## Closing
- [Close](cmd:file.close) ({{key:Ctrl+W}}) closes the drawing that is up. If it has unsaved changes it asks "Save changes to (name)?" with **Save**, **Don't Save** and **Cancel**.
- [Close All](cmd:file.closeAll) closes every drawing, asking about each unsaved one.
- Closing the last tab leaves one new empty Untitled, so the window is never blank.
- Closing the AlmostCAD window asks once about all of them: "Save changes to (name)?" for one unsaved drawing, or "Save changes to 3 drawings?" for several. **Save** saves them all, and one Cancel stops it.

## If AlmostVector stops
Every unsaved drawing gets its own recovery copy. After a crash, the **Recover unsaved work** box comes up once for each copy, and each drawing you recover opens in its own tab, still unsaved. See [Recovering unsaved work](help:vec-recovery).
