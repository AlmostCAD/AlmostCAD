---
program: jdpdf
area: VIEW
kind: guide
keywords: [layers, two pages, full screen, underline, squiggly, qr code, view drawing, presentation, text markup]
related: [pdf-show-layers, pdf-two-pages, pdf-two-pages-cover, pdf-full-screen, pdf-underline, pdf-squiggly, pdf-qr-code, pdf-guide-markups]
order: 36
---
# Layers, page layouts and text marks

Ways to look at a drawing set, and three more markups.

| Command | Where | Key | What it does |
|---|---|---|---|
| [Layers](cmd:show-layers) | {{ui:VIEW › PANELS}} | | Turn the PDF's own layers on and off. |
| [Two Pages](cmd:two-pages) | {{ui:VIEW › LAYOUT}} | | Pages two side by side. |
| [Two Pages with Cover](cmd:two-pages-cover) | {{ui:VIEW › LAYOUT}} | | The same, with page 1 alone first. |
| [Full Screen](cmd:full-screen) | {{ui:VIEW › LAYOUT}} | {{key:F11}} | The drawing alone on the screen. |
| [Underline](cmd:underline) | {{ui:MARKUP › TEXT}} | | A line under words. |
| [Squiggly](cmd:squiggly) | {{ui:MARKUP › TEXT}} | | A wavy line under words. |
| [QR Code](cmd:qr-code) | {{ui:MARKUP › STAMP}} | | A code a phone reads. |

## Layers
A drawing exported with its layers keeps them in the PDF. Open **Layers** and click the eyes to hide what you do not need: the grid while you take off duct, the notes while you check the plan.

What you hide is gone from the drawing, the thumbnails, Find and snapping, so a measurement never snaps to a line you cannot see. Print and Save Flattened Copy leave hidden layers out.

Hiding layers does not change the file. To save the layers showing now as the file's default view, tick **Save layer visibility** at the foot of the panel before you save.

## Two pages and full screen
**Two Pages** pairs the pages side by side. **Two Pages with Cover** puts page 1 alone first. {{key:PgDn}} and {{key:PgUp}} move by whole pairs, and Fit Page fits the pair.

**Full Screen** ({{key:F11}}) hides everything but the drawing. The arrow keys turn the pages and {{key:Esc}} brings everything back.

## Underline and Squiggly
They work like Strikeout and Highlight Text: pick the tool and drag across the drawing's words. On text that is not real text, drag a band across it. Both have a color, a Subject, a Status and replies, and both are saved as standard markups other PDF programs show and edit.

## QR codes
**QR Code** asks for a link or text and a size in inches, then you click the sheet to place it. Double-click it later to change it. Use it to link a printed sheet to the job's files or to a submittal.
