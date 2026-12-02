---
program: jdpdf
area: FORMS
kind: command
commands: [form-fill-csv]
keywords: [fill from csv, mail merge form, batch fill, many filled copies, one pdf per row]
related: [pdf-guide-form-designer, pdf-form-export, pdf-form-import]
order: 132
---
# Fill From CSV

Fill From CSV makes one filled copy of the form for each row of a spreadsheet saved as CSV.

## How to use it
1. Click **Fill From CSV** in the DATA group on the FORMS tab.
2. Click **CSV File…** and pick the file. Its first row names the fields. The cells can be separated by commas, semicolons or tabs: AlmostPDF finds which from the first row. The dialog counts the rows and shows the first file names.
3. In **Name files from**, pick the column the file names come from (or Row number).
4. Pick the folder (the web version saves to your browser's downloads).
5. Tick **Flatten the copies** to make the values part of the page.
6. Click **Make Copies**. It is grayed, with the reason under the settings and on the button, until a copy can be made: a file picked, at least one row under the header, a column that names a field of this form, and a folder.

## Tips
- A name already in the folder gets (2), (3) ... added; nothing is written over.
- Calculated fields are worked out for each copy.
- The open form itself does not change.

## Where it is
{{ui:FORMS › DATA}}

{{show:form-fill-csv}}
