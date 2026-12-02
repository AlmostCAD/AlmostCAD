---
program: jdpdf
area: File menu
kind: command
commands: [doc-props]
keywords: [document properties, file properties, title, author, subject, keywords, metadata, pdf version, page size, producer, creator]
related: [pdf-guide-document, pdf-cleanup, pdf-security]
order: 6
---
# Document Properties

Shows what the PDF says about itself, and lets you change its title, author, subject and keywords.

## How to use it
1. Pick **Document Properties…** from the File menu.
2. Change **Title**, **Author**, **Subject** or **Keywords**. Separate keywords with commas.
3. Click **Apply**. **Cancel** changes nothing.

## What it shows
Under the four boxes: the file, the program that made it (Creator) and the one that wrote the PDF (Producer), when it was created and last changed, the PDF version, the file size, how many pages and the page sizes in inches (for example "36 × 24 in (12 pages)"), how many bookmarks and attachments, how it is protected, and what [Clean Up Document](cmd:cleanup) will take out, if anything.

## Tips
- The title is the document's only title: [Tag Document](cmd:tag-document) and the **Title and Language** box that the Accessibility Check's Fix button opens show and change this same value, and a tagged file tells PDF readers to show it in their window title bar.
- The change is one step in [Undo](cmd:undo). [Save](cmd:save) writes it into the PDF. When the file also carries its details in an XMP packet (many programs read that first), Save writes the new title, author, subject and keywords into that packet too, with the date it changed, so every program shows the same values. A packet that cannot be read is taken out.
- An empty box takes that value out of the file.
- After a Save, Producer reads AlmostPDF.
- **Clean Up…** and **Security…** at the bottom keep your changes and open those windows.

## Where it is
{{ui:File menu}}

{{show:doc-props}}
