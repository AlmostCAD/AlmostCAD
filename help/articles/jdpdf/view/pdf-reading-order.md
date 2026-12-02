---
program: jdpdf
area: VIEW
kind: command
commands: [reading-order]
keywords: [reading order, tags panel, tag tree, change tag, reorder tags, structure tree, tag type, accessibility]
related: [pdf-guide-accessibility, pdf-tag-document, pdf-alt-text, pdf-a11y-check]
order: 81
---
# Reading Order

Reading Order opens the **Tags** tab of the left panel: the PDF's tags as a tree, in the order a screen reader reads them.

## How to use it
1. Click **Order** in the ACCESSIBILITY group on the VIEW tab, or click the **Tags** tab of the left panel.
2. Each row shows the tag's type (H1, P, Figure, Table...), its words and its page. A figure with no alt text says **No alt text** in orange.
3. Click a row: the page scrolls to it and its place is outlined in blue. Double-click to zoom to it. {{key:Up}} and {{key:Down}} pick the row above or below.
4. Click the arrow at the left of a row to fold or open what is under it. Table rows and list items start folded.

## Changing the tags
- **Type**: pick a row, then choose its type in the list at the top of the panel.
- **Order**: drag a row. Drop it on the upper half of another row to put it before that one, or the lower half to put it after. Drop it on the middle of a list, table, section or figure to put it inside, at the end (the row is outlined in orange).
- **Alt text**: pick a figure, then click **Alt Text...** at the top of the panel. See [Alt Text](cmd:alt-text).
- Right-click a row for **Alt Text...**, **Tag Type**, **Show on Page** and **Zoom To**.

Each change is one step of Undo. Save the file to write them into the PDF.

## The check's results
After [Accessibility Check](cmd:a11y-check), its results show under the tree, each with **Show** and, when it can be fixed here, the button that fixes it (**Fix**, **Tag** or **Alt Text...**). **CSV** at the foot saves them as a list. The X closes them.

## Tips
- With no tags yet, the panel says so. **Tag...** at its foot runs [Tag Document](cmd:tag-document).
- A file tagged by another program shows its own tags. Their words appear a moment after the panel opens, while its pages are read.

## Where it is
{{ui:VIEW › ACCESSIBILITY}}

{{show:reading-order}}
