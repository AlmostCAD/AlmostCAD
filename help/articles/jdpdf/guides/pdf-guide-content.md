---
program: jdpdf
area: PAGES
kind: guide
keywords: [redaction, redact, ocr, recognize text, scanned set, searchable, reduce file size, compress, repair, damaged pdf, sending a set]
related: [pdf-mark-redaction, pdf-mark-text-redaction, pdf-apply-redactions, pdf-ocr, pdf-reduce-size, pdf-repair, pdf-guide-edit-pdf, pdf-search]
order: 38
---
# Redaction, scans and file size

Four jobs that come up when a set is issued or received: taking information out for good, making a scanned set searchable, making a big file small enough to send, and opening a file that is damaged.

## Where the tools are
| Tool | Where | What it does |
|---|---|---|
| [Mark for Redaction](cmd:mark-redaction) | {{ui:MARKUP › REDACT}}, {{key:Shift+R}} | Drag a box over what has to go. |
| [Mark Text for Redaction](cmd:redact-search) | {{ui:MARKUP › REDACT}} | Find a word or number and mark every place it is. |
| [Apply Redactions](cmd:apply-redactions) | {{ui:MARKUP › REDACT}} | Take out what is under the marks, for good. |
| [Recognize Text (OCR)](cmd:ocr) | {{ui:PAGES › DOCUMENT}} | Read the words of a scan into an invisible text layer. |
| [Reduce File Size](cmd:reduce-size) | {{ui:PAGES › DOCUMENT}} | Make the file smaller. |
| [Repair](cmd:repair) | {{ui:PAGES › DOCUMENT}} | Rebuild a damaged file as a new one. |

## Taking information out
Covering a name with a filled box only hides it: the words are still in the file and anyone can copy them out. Redaction removes them.
1. Mark what has to go: drag boxes with **Mark Area**, or use **Mark Text** to find a name or number on every page.
2. Check the marks. They are markups: listed in the Markups List as **Redaction**, and you can move, resize or delete them. Save keeps them as marks if you need to come back later.
3. Click **Apply**, pick the fill color (black at first) and any overlay text, and apply.
4. Look over the pages, then save. Until you save, Undo brings everything back; after, it is gone for good.

Text, lines, picture pixels, markups and form fields under the marks are all taken out. A line running through a mark is cut where it crosses; the rest of it stays.

## A scanned set
A scan is a picture of a sheet: it has no text to find. Run **Recognize Text** on it. The words are read on this computer and put under the drawing as invisible text, each one where it was read. Then:
- **Find** and **Select Text** work on the scan.
- **Mark Text for Redaction** can find names on it.
- **Edit Text** can retype a word: the new words are written on top over a white box.

Sheets whose text is drawn as lines (it cannot be retyped, see [This text cannot be retyped](help:pdf-troubleshoot-cant-retype)) get the same treatment.

## Sending a big set
Scanned sheets and photos make files big. **Reduce File Size** brings pictures down to the dpi of its level, stores duplicate pictures and fonts once and drops what nothing uses. Use **Save a smaller copy** to keep the original as it is. The message at the end gives the size before and after.

## A file that will not open
When a file is damaged, the message that it could not be opened offers **Repair…**. You can also run **Repair** from the ribbon on any file. Pages that can be read are copied as they are; the rest are rebuilt as pictures with their text kept under them. The repaired file opens as a new, unsaved file and a message lists what could not be kept.
