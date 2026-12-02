---
program: jdpdf
area: FORMS
kind: command
commands: [field-text]
keywords: [text field, fill-in box, type in box, number field, currency field, total, calculate, sum]
related: [pdf-guide-form-designer, pdf-form-prepare]
order: 111
---
# Text Field

A box to type in. It can be one line or several, show numbers, money, percentages or dates, and work out a total from other fields.

## How to use it
1. Click **Text** in the PREPARE group on the FORMS tab.
2. Drag a box on the page for the field, or click for the standard size.
3. The new field is picked and named (Text1 and so on). Set its name and properties in the Properties panel.

The tool goes back to [Prepare Form](cmd:form-prepare) after one field; double-click the button to keep it on until you press {{key:Esc}}. Adding a field is one step of {{key:Ctrl+Z}}.

## Format
In the **Format** section of the Properties panel:
- **Number**: shown with the **Decimals** you pick and the **Separators** (1,234.56, 1234.56, 1.234,56 or 1234,56).
- **Currency**: the same with a **Symbol** ($, €, £, ¥).
- **Percent**: the number you type is the percent: typing 15 or 15% shows 15%. The file keeps it as the fraction 0.15, which is what the standard percent format other PDF programs run shows as 15%.
- **Date**: shown in the **Pattern** you pick (mm/dd/yyyy, yyyy-mm-dd, mmm d, yyyy ...).

While you type, the field shows the plain number (a percent as the percent); when you leave it, it shows it formatted. A number is read in the field's own separators: with 1,234.56 you can type 1,234.5 or 1234.5, and 1.234,5 only reads with 1.234,56 or 1234,56. Letters, a space inside the number or commas out of place ("12abc", "5 3", "1,2,3") get the message "Type a number", and the field goes back to the value it had.

## Calculate
Set **Value is** to Sum, Product, Average, Minimum or Maximum and tick the fields it is worked out from. The total updates as the form is filled in and cannot be typed in. A form made in another PDF program with the standard calculation (Sum, Product, Average, Minimum or Maximum of fields) totals the same way when you open and fill it here, in the file's calculation order, and Save writes the results into the file. It is saved as the standard calculation other PDF programs run, so they total it too.

## Where it is
{{ui:FORMS › PREPARE}}
On the ribbon the button is labeled **Text**.

{{show:field-text}}
