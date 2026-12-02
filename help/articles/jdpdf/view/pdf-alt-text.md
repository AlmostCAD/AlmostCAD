---
program: jdpdf
area: VIEW
kind: command
commands: [alt-text]
keywords: [alt text, alternate text, describe picture, figure description, image description, accessibility]
related: [pdf-guide-accessibility, pdf-reading-order, pdf-tag-document, pdf-a11y-check]
order: 82
---
# Alt Text

Alt Text gives a figure the words a screen reader says in place of the picture or drawing.

## How to use it
1. Click **Alt Text** in the ACCESSIBILITY group on the VIEW tab. It works on the figure picked in the [Reading Order](cmd:reading-order) panel, or else on the first figure that has none.
2. The box shows the figure's page and a picture of it.
3. Type what it shows, the way you would say it to someone on the phone, for example "Plan of the first floor supply duct".
4. Click **OK**.

The figure's row in the Tags panel shows the words. Undo takes them back. Save the file to write them into the PDF.

## Tips
- The box does not close empty: "Type the alt text" says so.
- The command is grayed until a figure is tagged. Run [Tag Document](cmd:tag-document) first.
- [Accessibility Check](cmd:a11y-check) lists every figure with no alt text, and its **Alt Text...** button opens this box for it.

## Where it is
{{ui:VIEW › ACCESSIBILITY}}

{{show:alt-text}}
