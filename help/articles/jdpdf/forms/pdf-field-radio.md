---
program: jdpdf
area: FORMS
kind: command
commands: [field-radio]
keywords: [radio button, option button, pick one, choice group]
related: [pdf-guide-form-designer, pdf-form-prepare]
order: 113
---
# Radio Button

Round buttons of which only one in a group can be on. All the buttons of a group share one name; each has its own **Export value** (Choice1, Choice2 ...), which is what the form saves.

## How to use it
1. Click **Radio** in the PREPARE group on the FORMS tab.
2. Drag a box on the page for the field, or click for the standard size.
3. The new field is picked and named (Group1 and so on). Set its name and properties in the Properties panel.

The tool goes back to [Prepare Form](cmd:form-prepare) after one field; double-click the button to keep it on until you press {{key:Esc}}. Adding a field is one step of {{key:Ctrl+Z}}.

## Making a group
1. Place the first button: a new group is made.
2. Keep it picked and place the next one with **Radio**: it joins the same group. The status line says so.
3. To put a button into another group later, give it that group's name in **Group name**.

## Where it is
{{ui:FORMS › PREPARE}}
On the ribbon the button is labeled **Radio**.

{{show:field-radio}}
