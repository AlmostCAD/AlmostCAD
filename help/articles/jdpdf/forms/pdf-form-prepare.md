---
program: jdpdf
area: FORMS
kind: command
commands: [form-prepare]
keywords: [prepare form, form designer, make a fillable form, edit form fields, move field, resize field, field properties]
related: [pdf-guide-form-designer, pdf-field-text, pdf-form-detect, pdf-form-taborder, pdf-form-align]
order: 110
---
# Prepare Form

Prepare Form is where you build a fillable form: you pick, move, resize, copy and delete its fields, and set each one's properties. A file's own fields show here too, so you can change a form made in another program.

## How to use it
1. Click **Prepare** in the PREPARE group on the FORMS tab, or press {{key:Shift+F}}.
   The fill-in boxes are replaced by blue outlines, each with the field's name over it.
2. Click a field to pick it. {{key:Shift}}+click adds one, {{key:Ctrl}}+click adds or drops one. Drag on the page to pick several: left to right takes what is wholly inside, right to left takes what it touches.
3. Drag a picked field to move it ({{key:Shift}} keeps it straight across or down). Drag one of its eight handles to resize it.
4. The arrow keys nudge the picked fields; {{key:Shift}} with an arrow nudges 10 points.
5. Set the field's properties in the Properties panel (see below). A double-click on a field opens the panel.
6. Press {{key:Esc}} to drop the pick, and again to leave Prepare Form and fill the form in.

Every move, resize and change is one step of {{key:Ctrl+Z}}.

## Keys
| Key | What it does |
|---|---|
| {{key:Delete}} | Deletes the picked fields |
| {{key:Ctrl+C}} / {{key:Ctrl+V}} | Copies the picked fields and pastes them on the page you are on (a little to the side on the same page) |
| {{key:Ctrl+X}} | Cuts them |
| {{key:Ctrl+D}} | Duplicates them |
| {{key:Ctrl+A}} | Picks every field on the page |

## The Properties panel
- **Field**: Name (it changes when you press {{key:Enter}} or click away), Tooltip, Default value. A radio button has a **Group name**: give it the name of another group and it joins that group.
- **Options**: Required, Read-only, and for a text field Multi-line and Max length.
- **Text**: Font (Helvetica, Helvetica Bold, Times, Courier) and Size (Auto fits the box).
- **Choices**: for a drop-down or list box, one choice per line.
- **Export value**: what a check box or a radio button saves when it is ticked.
- **Format** and **Calculate**: see [Text Field](cmd:field-text).
- **Arrange**: with two or more picked, the align buttons; Duplicate and Delete; the page and size of one field.

## Tips
- Renaming a field moves what was typed in it and fixes the calculations that use it. An empty name is refused with a message and the field keeps its name.
- A name cannot hold another (`Job` and `Job.Number` cannot both be fields): the panel says so.
- Save the file to keep the form. It is saved as standard form fields that fill in other PDF programs too.

## Where it is
{{ui:FORMS › PREPARE}}
On the ribbon the button is labeled **Prepare**.

{{show:form-prepare}}
