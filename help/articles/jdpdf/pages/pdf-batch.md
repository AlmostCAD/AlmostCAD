---
program: jdpdf
area: PAGES
kind: command
commands: [batch]
keywords: [batch, batch process, many files, whole folder, every file, watermark all files, bates across files, action list, run again, save batch, presets, password many files, document properties all files, clean up all files, tag all files]
related: [pdf-guide-batch, pdf-watermark, pdf-header-footer, pdf-page-numbers, pdf-bates, pdf-remove-stamps, pdf-ocr, pdf-reduce-size, pdf-apply-redactions, pdf-remove-blank, pdf-export-images, pdf-doc-props, pdf-cleanup, pdf-security, pdf-tag-document]
order: 84
---
# Batch Process

Runs the same steps on many PDF files, one after another: stamp a watermark and page numbers on a whole job folder, Bates number a submittal across its files, make a folder of scans searchable. You pick the files, list the steps, say how the results are saved, and run. A report at the end says what happened to each file.

## How to use it
1. Click **Batch** in the DOCUMENT group on the PAGES tab, or click **File**, then **Batch Process…**.
2. Add the files:
   - **Add Files…** picks PDF files.
   - **Add Folder…** takes every PDF in a folder. With **Include sub-folders** ticked it takes the PDFs in its sub-folders too.
   - **Add Open Files** adds the files open in AlmostPDF that are saved on disk.
   Drag a file, or pick it and click **Up** or **Down**, to change the order. **Sort** sorts by folder, then name. The order matters for Bates numbers and for Combine into One PDF.
3. Click **Add Step…** and pick a step. Its settings open in the same dialog the command uses (Watermark opens the Watermark dialog, and so on). Click **OK** to add it. Add more steps the same way. They run in the order of the list.
   Double-click a step, or pick it and click **Settings…**, to change its settings. The delete button at the end of its row takes it off the list.
4. Under **Save**, pick how the results are saved in **Save as**:
   - **Copies in a folder**: click **Folder…**, or tick **Beside each file**. Type the **File name**: `{name}` is the file's own name, `{date}` today's date (2026-11-15), `{n}` its number in the list. The line under it shows the first file's name.
   - **Over the original files**: each file is written over when its steps are done. The file as it was is kept beside it as "*name* (backup).pdf".
   - **Only what the steps write**: no PDF is written; for a batch that only exports pictures.
5. Click **Run**. The box shows the file and the step it is on. **Cancel** (or {{key:Esc}}) stops after the step in hand.
6. The report lists each file: **Done** with the files it wrote and what each step did (pages turned, places redacted, Bates numbers), or **Skipped** with why. **Show Folder** opens the folder of the first file written.

## Saving a batch to run again
Click **Save Batch…** and type a name. The steps and the Save settings are kept (the file list is not). Passwords are never kept: a saved batch with a **Security** step asks for them again before it runs. Pick it later in the **Batch** list. Saving again under the same name changes it; **Delete Batch** takes it off the list. The **Batch** list also has ready-made **Presets**:
- Preliminary set: watermark and page numbers
- For fabrication: stamp, footer, flatten
- Submittal: Bates numbers across the files
- Make scans searchable (text layer, smaller)
- Smaller copies for email
- One file per sheet

When the dialog opens again it has the steps and Save settings it had when it was last closed.

## The steps
| Step | What it does to each file |
|---|---|
| Watermark, Header & Footer, Page Numbers | The same stamps as on PAGES › STAMPS, on the pages you pick (All, Odd, Even, or a page list such as 1-3, 7). They stay editable. {date} is the day the batch runs. |
| Bates Numbering | Bates numbers that run on from file to file, in the order of the list. |
| Remove Stamps | Takes off stamps made in AlmostPDF, stamps other programs marked in the pages, or both. |
| Rotate Pages | Turns all, odd, even, portrait or landscape pages, or a page list, right, left or a half turn. |
| Remove Blank Pages | Takes out pages inked up to the limit, keeping pages that have markups if you tick it (a file keeps at least one page). |
| Recognize Text | Reads the words of scanned pages into invisible text (pages that have text already can be skipped). |
| Redact Words | Finds each word or number you type on every page and takes it out for good, filled with the color you pick. Tick **Pattern** to find with wildcards, as in Mark Text for Redaction: `*` any run of letters and signs in a tag, `?` one of them, `#` one digit (SA-##). |
| Reduce File Size | Makes the file smaller at the level you pick. Put it last. |
| Flatten Markups | Draws the markups and form fields into the pages. |
| Set Document Properties | Sets the title, author, subject and keywords. A box left blank keeps what each file has. In the title and keywords `{name}` is the file's own name and `{date}` today's date. |
| Clean Up Document | Takes out what you tick: metadata, scripts, embedded files, form-field actions, hidden layers. The report says what was found and removed in each file. A Set Document Properties or Tag Document step after it still writes its title. |
| Security | Protects each file written with AES-256: an open password, and/or restricted printing, copying, editing and form filling with an owner password. After Split each part is protected. It goes after Combine into One PDF. |
| Tag Document | Tags every page for accessibility (headings, paragraphs, lists, tables, figures, form fields, in reading order), with the title (blank: the file's own) and language you pick. |
| Export Pages as Images | Writes a PNG or JPEG of every page into the Save folder (beside each file when Save writes over the files). |
| Combine into One PDF | Puts the files together in the order of the list, a bookmark for each, as one file named in the step. The steps after it work on the combined file. |
| Split | Writes each file as its parts (every page, every few pages, or at each bookmark). It goes last; `{name}` is the part's name. |

## Files that are open
A batch reads the files from disk. It never changes a file open in AlmostPDF behind your back:
- A file open with changes not saved is skipped. The list flags it, and the report says why. Save it or close it, then run the batch on it again.
- A file that is open is never written over: with **Over the original files** it is skipped. Copies of it are fine.
- A copy is never written over an existing file: "name (2).pdf" is used instead.

## Tips
- Cancel never leaves half a file: the files finished are kept, the file in hand is not written, and the ones after it are listed as not started.
- A password-protected file, or one that is not a PDF, is skipped with the reason.
- The Add Step menu lists the steps in groups: Stamps, Pages, Content, Document and Files.
- The web version cannot read folders or write files, so Batch Process is grayed there.

## Where it is
{{ui:PAGES › DOCUMENT}}

{{show:batch}}
