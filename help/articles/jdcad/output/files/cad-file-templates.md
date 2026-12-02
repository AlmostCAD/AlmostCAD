---
program: jdcad
area: DESIGN
kind: command
commands: [file.newFromTemplate, file.saveTemplate]
keywords: [design template, new from template, save as template, starting design, my template, custom template, reuse design, parameters asked]
related: [cad-file-new, cad-file-saveas, cad-drawing-templates, suite-templates]
order: 45
---
# Design Templates

A design template is a design you start new ones from. New from Template opens a copy, and can ask for the sizes first.

## Save a template
1. Open or make the design to start from.
2. Choose **File › Save as Template…**.
3. Give it a name and a few words.
4. Under **ASK FOR THESE WHEN IT IS USED**, the user parameters are all ticked: untick any you do not want asked, like a duct's width and length. A design with no user parameters shows a tip instead. Make user parameters with **Modify › Change Parameters**.
5. Click **Save Template**. A picture of the design is kept with it.

The whole design is kept: its timeline, sketches, parameters, settings, appearances and drawings.

## Start from a template
1. Choose **File › New from Template…**.
2. Pick the template and click **Next**.
3. Type a **Design name** and the values it asks for: 24 in, 2 ft, 610 mm, or an expression like Width / 2.
4. Click **Create**. The new design opens in a tab of its own, built with your values. The designs open now stay open. It is not saved yet: save it to keep it.

## Tips
- The library window can Rename, change the Description, Delete, Save a Copy, Bring In and, on the desktop, Open Folder.
- An empty design cannot be saved as a template.
- On the desktop, templates are files in Documents\AlmostCAD\Templates\Designs. A deleted one goes to the Recycle Bin.
- A value that cannot be read is named in a message, and the box opens again with what you typed, to fix it.
- A length that was more than 0 in the template must stay more than 0.

## Where it is
{{ui:File menu › New from Template…}}

{{show:file.newFromTemplate}}
