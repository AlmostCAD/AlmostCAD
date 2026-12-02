---
program: jdpdf
area: VIEW
kind: command
commands: [show-bookmarks]
keywords: [bookmarks, outline, table of contents, sheet list, bookmark panel, nest bookmarks, reorder bookmarks]
related: [pdf-guide-document, pdf-add-bookmark, pdf-sheet-numbers, pdf-show-pages]
order: 98
---
# Bookmarks

Opens the left panel on the file's bookmarks: its outline, shown as a tree.

## How to use it
1. Click **Bookmarks** in the PANELS group on the VIEW tab.
2. Click a bookmark to go to its sheet, at the view it was made with.
3. Click the arrow in front of a bookmark to show or hide the ones inside it. The **+** and **−** buttons at the top expand or collapse them all.

## What you can do in the panel
- **Add** (or {{key:Ctrl+B}}): a new bookmark at the sheet and view on screen, put after the one picked. Type its name and press {{key:Enter}}.
- **From Sheet Titles**: one bookmark per sheet, named from its sheet number and title, for example "M-101 - Level 1 Ductwork". When the file already has bookmarks it asks: **Replace Them** or **Add at the End**.
- **Rename** (or {{key:F2}}, or double-click): the name becomes a box. {{key:Enter}} keeps it, {{key:Esc}} leaves it as it was.
- **Delete** (or {{key:Del}}): the bookmark and the ones inside it.
- Drag a bookmark: drop it on the top edge of another to put it before, on the bottom edge to put it after, or on the middle to put it inside. An orange line or box shows where it lands. A bookmark never goes inside itself.
- Right-click a bookmark for Go To, Rename, Set to Current View, Add Bookmark, Add Bookmark Inside, Expand or Collapse, and Delete.
- With the panel clicked, the arrow keys move up and down the list, {{key:Right}} and {{key:Left}} expand and collapse, {{key:Enter}} goes to the bookmark.

## Tips
- Every change is one step in [Undo](cmd:undo). [Save](cmd:save) writes the tree into the PDF, so other PDF programs show the same bookmarks.
- Expanding and collapsing in the panel does not change the file.
- A bookmark whose sheet was deleted goes nowhere (pointing at it says so). Save keeps it only as a folder for the bookmarks inside it.
- From Sheet Titles needs sheet numbers or titles. [Sheet Numbers & Titles](cmd:sheet-numbers) reads them from the title blocks.

## Where it is
{{ui:VIEW › PANELS}}

{{show:show-bookmarks}}
