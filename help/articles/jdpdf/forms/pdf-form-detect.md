---
program: jdpdf
area: FORMS
kind: command
commands: [form-detect]
keywords: [detect fields, find fields, make flattened form fillable, auto form, scan form fields]
related: [pdf-guide-form-designer, pdf-form-prepare, pdf-field-text]
order: 120
---
# Detect Fields

Detect Fields looks at a flattened form (one with no fields, only printed blanks) and proposes fields for you to keep.

## How to use it
1. Click **Detect** in the PREPARE group on the FORMS tab. Prepare Form turns on.
2. With more than one page, pick **This page** or **All pages** and click **Detect**.
3. The proposals are outlined in orange on the page and listed with their names, kinds and pages. Click a row to see it on the page.
4. Untick what is not a field, change a name or switch a kind (Text Field or Check Box). **All / None** ticks or unticks them all.
5. Click **Add Fields**. They are added in one step of {{key:Ctrl+Z}} and picked.

## What it finds
- A fill-in line with a label to its left ("Job Name: ______"), or a run of underscores: a text field sitting on the line.
- A box with a label to its left or above it, or with a small caption in its top corner: a text field inside it. A box more than about two lines high becomes a multi-line field.
- A small square with a label beside it: a check box.
The label becomes the field's name and its tooltip.

## Tips
- A line under words (an underlined title) and a box already full of words are left out, and so is anything over a field that is already there.
- It reads the page's own lines and text. A scanned form is a picture: draw its fields with the field tools.

## Where it is
{{ui:FORMS › PREPARE}}
On the ribbon the button is labeled **Detect**.

{{show:form-detect}}
