---
program: jdpdf
area: PAGES
kind: command
commands: [ocr]
keywords: [ocr, recognize text, scanned drawings, scan, searchable pdf, text layer, read text from picture, shx text, text drawn as lines]
related: [pdf-guide-content, pdf-search, pdf-edit-text, pdf-troubleshoot-cant-retype, pdf-mark-text-redaction]
order: 80
---
# Recognize Text (OCR)

Reads the words on a scanned sheet, or on a sheet whose text is drawn as lines, and puts them under the drawing as invisible text. Nothing changes on screen, but afterwards [Find Text](cmd:search), [Select Text](cmd:text-select), copying, [Mark Text for Redaction](cmd:redact-search) and [Edit Text](cmd:edit-text) work on those words.

The reading is done on this computer. Nothing is sent anywhere.

## How to use it
1. Click **Recognize Text** in the DOCUMENT group on the PAGES tab.
2. Type the **Pages** to read (all of them at first), or click **This page**.
3. Pick the **Quality**: Normal (200 dpi), or Fine (300 dpi) for small text. Fine is slower.
4. Leave **Skip pages that already have text** ticked to read only the scans and the sheets with no text.
5. Leave **Also read text running up the sheet** ticked to read duct sizes and labels turned up the side. It takes about twice as long.
6. Click **Recognize**. The box shows which page is being read. **Cancel** (or {{key:Esc}}) stops; the page being read is dropped and the pages finished by then are kept.

All the pages read are one undo step.

## What you get
- Each page is read upright: first as it is shown, and when that does not read as text (a sheet turned on the page, or a scan stored sideways), turned the other ways, keeping the way that reads best. A turned page takes longer.
- Each word is placed and stretched over the place it was read, so a found word lights up where it is on the sheet.
- Reading a page again replaces its old text layer.
- With [Edit Text](cmd:edit-text) or [Edit Paragraph](cmd:edit-paragraph), a recognized word can be retyped: the new words are written on top of the page over a white box where the old ones were read.
- Save keeps the text layer in the file, so other PDF programs can search it too.

## Tips
- Readings are not always right, especially on small or faint text. Check numbers that matter.
- It reads English letters and digits.
- A page whose text is already text (most drawing sets from a drafting program) does not need it.

## Where it is
{{ui:PAGES › DOCUMENT}}

{{show:ocr}}
