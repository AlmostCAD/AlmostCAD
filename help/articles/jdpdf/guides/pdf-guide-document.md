---
program: jdpdf
area: VIEW
kind: guide
keywords: [bookmarks, attachments, document properties, metadata, clean up, password, security, encrypt, outline, embedded files, sending a set out]
related: [pdf-show-bookmarks, pdf-add-bookmark, pdf-show-attachments, pdf-doc-props, pdf-cleanup, pdf-security, pdf-guide-sheet-sets]
order: 36
---
# The file itself: bookmarks, attachments, properties and security

Besides its sheets, a PDF carries a few things of its own: bookmarks that jump to sheets, files stored inside it, its title and author, scripts and form actions, and a password. These tools show and change them. Every change is one step in [Undo](cmd:undo), and [Save](cmd:save) writes it into the PDF, so other PDF programs see the same.

| Tool | Where | What it does |
|---|---|---|
| [Bookmarks](cmd:show-bookmarks) | {{ui:VIEW › PANELS}} | The file's bookmarks as a tree: go, add, rename, delete, drag to reorder and nest, make one per sheet. |
| [Add Bookmark](cmd:add-bookmark) | {{key:Ctrl+B}} | A bookmark at the sheet and view on screen. |
| [Attachments](cmd:show-attachments) | {{ui:VIEW › PANELS}} | Files inside the PDF: add, save, open, delete. |
| [Document Properties](cmd:doc-props) | {{ui:File menu}} | Title, author, subject, keywords, and what the file says about itself. |
| [Clean Up Document](cmd:cleanup) | {{ui:File menu}} | Takes out metadata, scripts, embedded files, form-field actions and hidden layers. |
| [Security](cmd:security) | {{ui:File menu}} | An open password and restrictions, written with AES-256; or the protection taken off. |

## Bookmarks for a drawing set
1. Run [Sheet Numbers & Titles](cmd:sheet-numbers) so every sheet has its number and title.
2. Open **Bookmarks** and click **From Sheet Titles**: one bookmark per sheet, "M-101 - Level 1 Ductwork".
3. For a detail you keep going back to, zoom to it and press {{key:Ctrl+B}}. Type a name and press {{key:Enter}}.
4. Drag that bookmark onto its sheet's bookmark to put it inside.

Click a bookmark to go there. {{key:F2}} renames, {{key:Del}} deletes.

## Files inside the PDF
A submittal, a fitting list or a schedule can travel inside the set. Open **Attachments** (its tab reads **Files**) and click **Add File…**. **Save As…** writes one back out. **Open** opens a PDF here in a new tab, and in the desktop program another file as a temporary copy in its own program, marked as downloaded (a .docx or .xlsx opens that way). An old-style .doc, .xls or .ppt never opens from a PDF: save it and open it yourself. A program or a script is never opened. Files attached to notes on the sheets are listed too.

## Before you send a set out
1. [Document Properties](cmd:doc-props): give it a clear title, and check the author.
2. [Clean Up Document](cmd:cleanup): take out what should not leave the shop, such as old author names, scripts, files you attached for yourself, or hidden layers. It counts what it finds first.
3. [Security](cmd:security): an open password, or restrictions such as no editing with an owner password.
4. [Save As](cmd:save-as) so your working copy stays as it was.

## A protected file
- A file that needs a password asks for it when it opens, and refuses a wrong one.
- Saving keeps the protection, with the password you typed and the restrictions it had. **Security… › Remove Protection** saves it without a password.
- A file that only has restrictions opens without a password, and is saved without them unless you set them again.
