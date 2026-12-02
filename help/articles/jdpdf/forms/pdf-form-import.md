---
program: jdpdf
area: FORMS
kind: command
commands: [form-import]
keywords: [import form data, load form data, fill from file, csv, xfdf]
related: [pdf-guide-form-designer, pdf-form-export, pdf-form-fill-csv]
order: 131
---
# Import Form Data

Import Form Data fills the form from a CSV or XFDF file.

## How to use it
1. Click **Import** in the DATA group on the FORMS tab.
2. Pick the file. The fields it names are filled in one step of {{key:Ctrl+Z}}.
3. A message says how many fields were filled, and how many names in the file are not on this form, and which value is not among which field's choices ("Welded" is not among the choices of Seam). Such a value is not put in the field.

## Tips
- In a CSV file the first row names the fields; the cells can be separated by commas, semicolons or tabs. When it has a File column, the row with this file's name is used; otherwise the first row.
- A check box takes Yes, Y, On, True, X, Checked, 1 or its export value as ticked.
- A calculated field works its value out again: it is not filled from the file.

## Where it is
{{ui:FORMS › DATA}}
On the ribbon the button is labeled **Import**.

{{show:form-import}}
