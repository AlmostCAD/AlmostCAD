---
program: jdpdf
area: PAGES
kind: guide
keywords: [batch, batch process, whole job folder, many files, issue a set, submittal, bates across files, run again, presets, protect a set, password, clean up before sending, accessibility]
related: [pdf-batch, pdf-guide-stamps, pdf-guide-content, pdf-guide-pages, pdf-guide-document, pdf-guide-accessibility, pdf-bates, pdf-watermark, pdf-security]
order: 39
---
# Working on many files at once

When a set goes out, the same work is done to every file: a watermark, page numbers, Bates numbers, a smaller copy for email. [Batch Process](cmd:batch) does it to a whole folder in one run, and keeps the list of steps so the next issue takes one click.

## Where it is
{{ui:PAGES › DOCUMENT}}, or **File**, then **Batch Process…**. It works on the files on disk, so it needs the desktop program: the web version grays it.

## Issuing a set
1. Open **Batch Process** and click **Add Folder…**. Pick the job's folder. Tick **Include sub-folders** first if the sheets are in folders by discipline.
2. Put the files in the order of the set (drag them, or **Sort**).
3. **Add Step…**: **Watermark…** (pick a preset such as FOR FABRICATION), **Page Numbers…**, and **Bates Numbering…** if the set is numbered. Each opens the same dialog as on PAGES › STAMPS.
4. Under **Save**, pick **Copies in a folder** in **Save as**, click **Folder…** and type a **File name** such as `{name} - FAB {date}`.
5. **Save Batch…** and name it, so the next issue starts from it.
6. **Run**, and read the report.

## A submittal numbered across its files
Add the files in the order they go in, then a **Bates Numbering…** step: the numbers carry on from one file to the next. Add **Combine into One PDF** to send it as one file with a bookmark for each.

## Making a folder of scans searchable
Pick the **Make scans searchable** preset: Recognize Text, then Reduce File Size, written over the files. Each file's old copy is kept beside it as "*name* (backup).pdf".

## Cleaning up and protecting a set before it goes out
1. Add the files, then **Add Step…** and, under Document, **Clean Up Document…**: tick **Scripts** and **Embedded files** (and **Metadata** to send no title, author or dates).
2. Add **Set Document Properties…** to give each file a title such as `{name} - issued for construction` and the author. A box left blank keeps what the file has.
3. Add **Security…** last: tick **Require a password to open the file** and type the password twice, or tick **Restrict** to keep the files from being edited or printed without an owner password.
4. Pick **Copies in a folder** and **Run**. The report says what Clean Up found in each file. The passwords are not kept when you save the batch: it asks for them again the next time.

## Tagging a set for accessibility
Add **Tag Document…**: leave the title blank to keep each file's own, or type one with `{name}` in it, and pick the language. Every page of each file is tagged.

## The rules it keeps
- Steps run in the order of the list, on one file at a time.
- A file open in AlmostPDF with changes not saved is skipped, and the report says so. An open file is never written over.
- **Split** goes last; **Combine into One PDF** and **Split** need **Copies in a folder**.
- **Security** goes after **Combine into One PDF**: it protects the file the batch writes.
- **Cancel** keeps the files already finished and writes nothing for the file in hand.

See [Batch Process](help:pdf-batch) for every step and setting.
