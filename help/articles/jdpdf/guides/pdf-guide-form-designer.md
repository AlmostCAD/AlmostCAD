---
program: jdpdf
area: FORMS
kind: guide
keywords: [make a form, form designer, fillable pdf, prepare form, form fields, detect fields, form data, csv, xfdf, calculate total, tab order]
related: [pdf-form-prepare, pdf-form-detect, pdf-field-text, pdf-field-checkbox, pdf-field-radio, pdf-field-dropdown, pdf-field-list, pdf-field-date, pdf-field-signature, pdf-form-taborder, pdf-form-align, pdf-form-export, pdf-form-import, pdf-form-fill-csv, pdf-guide-forms-signatures]
order: 81
---
# Making a fillable form

AlmostPDF builds fillable forms: a work order, a test report, a submittal cover sheet. The fields are saved as standard PDF form fields, so the form fills in here and in other PDF programs, keeps its formats and works out its totals there too.

## Where the tools are
Everything is on the FORMS tab: {{ui:FORMS › PREPARE}} builds the form, {{ui:FORMS › DATA}} moves what is filled in, in and out.

| Tool | What it does |
|---|---|
| [Prepare Form](cmd:form-prepare) ({{key:Shift+F}}) | Pick, move, resize, copy and delete fields, and set their properties |
| [Text Field](cmd:field-text) | A box to type in: numbers, money, percent, a date, or a total of other fields |
| [Check Box](cmd:field-checkbox) | A box to tick |
| [Radio Button](cmd:field-radio) | Pick one of a group |
| [Drop-Down](cmd:field-dropdown) | Pick one from a list that opens |
| [List Box](cmd:field-list) | Pick one or several from a list |
| [Date Field](cmd:field-date) | A date in the pattern you choose |
| [Signature Field](cmd:field-signature) | Where a signature goes |
| [Detect Fields](cmd:form-detect) | Finds the blanks of a flattened form |
| [Tab Order](cmd:form-taborder) | The order {{key:Tab}} goes through the fields |
| [Align](cmd:form-align) | Lines fields up, sizes and spaces them |
| [Export Form Data](cmd:form-export) | Saves the filled-in values as CSV or XFDF |
| [Import Form Data](cmd:form-import) | Fills the form from CSV or XFDF |
| [Fill From CSV](cmd:form-fill-csv) | One filled copy per row of a spreadsheet |

## Turning a printed form into a fillable one
1. Open the PDF and click **Detect** on the FORMS tab.
2. Untick what is not a field and click **Add Fields**.
3. Fix names in the Properties panel, add what was missed with the field tools, and set formats and totals.
4. Check the order with **Tab Order**, then press {{key:Esc}} twice and fill it in to try it.
5. Save.

## Totals and formats
A text field can show a number, currency, a percent or a date, and can be the Sum, Product, Average, Minimum or Maximum of other fields. The result updates as the form is filled in, and the same standard calculation is saved in the file, so other PDF programs total it too.

## A form from another program
Prepare Form shows a file's own fields. Moving or changing one takes the whole form into AlmostPDF; on save every field is written again as a standard form field, in tab order. {{key:Ctrl+Z}} puts the file's own form back as it was.

## Good to know
- While Prepare Form or a field tool is on, the fields are outlined instead of filled in. Press {{key:Esc}} to fill them in.
- Save Flattened Copy makes the filled values part of the page.
- Push buttons from another program keep their place, but not their caption or what they did when clicked.
- A field on a page you delete is left out when the file is saved.
