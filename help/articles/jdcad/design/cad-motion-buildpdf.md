---
program: jdcad
area: DESIGN
kind: command
commands: [motion.buildPdf]
keywords: [print build steps, assembly instructions pdf, work instruction pdf, 11x17, tabloid, build sheets, instruction sheets]
related: [cad-motion-build, cad-motion-buildpage, cad-bom]
order: 157
---
# Export Build Sheets

Export Build Sheets prints the build steps as 11 x 17 sheets in a .pdf.

## How to use it
1. Make the steps in [Build Steps](cmd:motion.build).
2. Turn the model the way you want the pictures to look. The pictures are taken the way the model is turned now.
3. Click **Export Build Sheets...** (open the menu under **EXPORT**). You can also click **Build Sheets...** in the Build Steps panel.
4. Pick a name and folder.

## What is in the .pdf
- A cover with the design pulled apart and the list of steps.
- The bill of materials.
- One page for each step, with its picture, its parts and its note.

## Tips
- The MATERIAL column comes from each body's [Physical Material](cmd:material).
- For a file you can open on a phone, use [Export Build Web Page](cmd:motion.buildPage).

## Where it is
{{ui:DESIGN › SOLID › EXPORT}} (open the menu under the group name)

{{show:motion.buildPdf}}
