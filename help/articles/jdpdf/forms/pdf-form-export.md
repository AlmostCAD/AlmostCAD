---
program: jdpdf
area: FORMS
kind: command
commands: [form-export]
keywords: [export form data, save form data, csv, xfdf, form to spreadsheet]
related: [pdf-guide-form-designer, pdf-form-import, pdf-form-fill-csv]
order: 130
---
# Export Form Data

Export Form Data saves what is filled in on the form, without the pages, as a spreadsheet or as standard form data.

## How to use it
1. Click **Export** in the DATA group on the FORMS tab.
2. Pick **CSV** (a spreadsheet: a File column, then one column per field and one row for this file) or **XFDF** (standard XML form data other PDF programs import).
3. Click **Export** and pick where to save it.

## Tips
- A check box saves its export value, or Off. A list box's picks are joined with "; " in CSV and are separate values in XFDF.
- Signature fields and buttons have no data and are left out.

## Where it is
{{ui:FORMS › DATA}}
On the ribbon the button is labeled **Export**.

{{show:form-export}}
