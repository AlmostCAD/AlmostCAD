---
program: jdpdf
kind: command
commands: [save]
keywords: [save pdf, write, keep, unsaved, ctrl s]
related: [pdf-save-as, pdf-guide-printing-saving, pdf-recovery]
order: 3
---
# Save

Saves your work into the PDF you opened, markups and all.

## How to use it
1. Press {{key:Ctrl+S}}, or click the save button on the quick bar next to File.
2. A message says "Saved <file name>". A file that was never saved (like "Untitled 1.pdf") asks for a name and folder first.

## What gets saved
- Your markups are written into the PDF as real PDF markups, so other PDF programs show them. AlmostPDF also keeps its own notes inside each one, so they come back **editable** when you reopen the file here.
- Page changes (rotate, delete, insert, reorder, crop), page scales, scale zones, sheet numbers, bookmarks and typed form fields are saved too.

## How to tell if you need to save
- A dot beside the file name on its tab.
- The status bar at the bottom right says **Not saved** or **Saved**.
- The window title starts with a dot while there are changes.

## Tips
- To keep the original and save under a new name, use [Save As](cmd:save-as).
- To make a copy where the markups are burned into the drawing, use [Save Flattened Copy](cmd:save-flat).
- AlmostPDF also keeps a recovery copy every minute while there are unsaved changes. See [Recovering unsaved work](help:pdf-recovery).
- If you are typing in a text box when you press {{key:Ctrl+S}}, the text is finished first and then saved.

## Where it is
{{ui:File menu}} · key {{key:Ctrl+S}}

{{show:save}}
