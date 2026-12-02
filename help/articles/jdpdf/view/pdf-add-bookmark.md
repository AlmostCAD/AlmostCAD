---
program: jdpdf
area: VIEW
kind: command
commands: [add-bookmark]
keywords: [add bookmark, new bookmark, bookmark this view, mark this spot, ctrl+b]
related: [pdf-show-bookmarks, pdf-guide-document]
order: 99
---
# Add Bookmark

Makes a bookmark that brings you back to the sheet and the view on screen: the same spot and the same zoom.

## How to use it
1. Show the part of the sheet you want to come back to (zoom and pan to it).
2. Press {{key:Ctrl+B}}, or click **Add** at the top of the Bookmarks panel.
3. The Bookmarks panel opens with the new bookmark, named from the sheet number and title (or "Page 3"), and its name ready to type over.
4. Type a name and press {{key:Enter}}. {{key:Esc}} keeps the name it was given.

## What you get
- The bookmark goes right after the one picked in the panel, at the same level. With nothing picked it goes at the end.
- Clicking it later shows that sheet with the same corner at the top left of the window and the same zoom.
- To put a bookmark inside another, right-click the other and pick **Add Bookmark Inside**.

## Tips
- To change where an existing bookmark goes, show the new view, right-click the bookmark and pick **Set to Current View**.
- Adding it and naming it are two steps in [Undo](cmd:undo).
- [Save](cmd:save) writes it into the PDF.

## Where it is
{{key:Ctrl+B}}, or Add in the Bookmarks panel ({{ui:VIEW › PANELS}})

{{show:add-bookmark}}
