---
program: jdpdf
area: VIEW
kind: command
commands: [show-attachments]
keywords: [attachments, embedded files, attach file, files in pdf, paperclip, file attachment, submittal in pdf]
related: [pdf-guide-document, pdf-cleanup, pdf-show-bookmarks]
order: 100
---
# Attachments

Opens the left panel on the files inside the PDF. Its tab is called **Files**.

## How to use it
1. Click **Attachments** in the PANELS group on the VIEW tab.
2. The list shows each file's name, size and type, and its description under it.
   - **Embedded in the file**: files stored in the PDF itself.
   - **On the pages**: files attached to a note on a sheet. Each shows its sheet ("p. M-101"). Click one to show where it sits.
3. Click a file to pick it, then use the buttons under the list.

## The buttons
- **Add File…**: pick one or more files on your computer. They are embedded in the PDF. A file whose name the list already has is stored as "*name* (2)", and characters a file name cannot hold (< > : " | ? *) are taken out; the message says which names changed, and the list shows the names the saved file holds.
- **Save As…**: saves the picked file where you choose.
- **Open** (or double-click): a PDF opens here in a new tab. In the desktop program another file opens as a temporary copy in its own program, marked as downloaded, so that program opens it protected. An old-style Word, Excel or PowerPoint file (.doc, .xls, .ppt) never opens from a PDF because it can hold macros: a message says "(name) could not be opened" and to save it and open it yourself (use **Save As…**). A .docx or .xlsx opens, marked as downloaded. Where that is not possible (the web version, for example) it is saved instead.
- The trash button (or {{key:Del}}): takes the file out. A note on a page is deleted like another program's markup.
- Right-click an embedded file for **Rename…** and **Edit Description…** too.

## Tips
- A program, a script or a shortcut is never opened from a PDF. AlmostPDF says so and offers to save it. Open it yourself only if you know what it is.
- Every change is one step in [Undo](cmd:undo). [Save](cmd:save) writes it into the PDF.
- [Clean Up Document](cmd:cleanup) can take out every attached file at once.

## Where it is
{{ui:VIEW › PANELS}}

{{show:show-attachments}}
