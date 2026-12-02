---
program: jdpdf
area: File menu
kind: command
commands: [cleanup]
keywords: [clean up, sanitize, remove metadata, remove javascript, remove scripts, remove attachments, remove hidden layers, form actions, strip pdf]
related: [pdf-guide-document, pdf-doc-props, pdf-show-attachments, pdf-security]
order: 7
---
# Clean Up Document

Takes out what a PDF carries besides its drawings, before you send it out.

## How to use it
1. Pick **Clean Up Document…** from the File menu.
2. AlmostPDF looks through the file and shows how many of each it found:
   - **Metadata**: title, author, dates, producer and XMP packets.
   - **Scripts**: JavaScript the file runs, on opening, from links and from form fields.
   - **Embedded files**: files stored in the PDF and file-attachment notes on the pages.
   - **Form-field actions**: what form fields do on their own (calculate, format, check, submit, reset).
   - **Hidden layers**: the content of layers that are off when the file opens, the markups on them, and those layers: their entries in the layer list and the pages, and their names, leave the file. Their names are listed.
3. Tick what to take out. A kind the file does not have cannot be ticked.
4. Click **Clean Up**.

## What you get
- A message such as "Removed on Save: 4 scripts, 2 embedded files" says what goes.
- Embedded files leave the Attachments panel at once, and metadata leaves Document Properties. The rest is taken out when you [Save](cmd:save).
- It is one step in [Undo](cmd:undo).

## Tips
- Nothing changes in the file until you save. Use [Save As](cmd:save-as) to keep the original as it was.
- A script that is one step of a longer action is taken out of it. The other steps stay.
- Hidden-layer content is taken out where the page marks it with the layer. Turn a layer on in the program that made the drawing first if you want to keep what is on it.

## Where it is
{{ui:File menu}}

{{show:cleanup}}
