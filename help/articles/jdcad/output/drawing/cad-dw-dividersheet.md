---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dividerSheet]
keywords: [separator page, product data below, cover sheet, slip sheet, submittal divider]
related: [cad-dw-newsheet, cad-dw-text]
order: 220
---
# Divider Sheet

Divider Sheet adds a sheet with one big line of text in the middle, to separate parts of a submittal package.

## How to use it
1. Click the **SHEET** label under the ribbon buttons (it has a small arrow) and choose **Divider Sheet**.
2. Type the **Text**. It starts as PRODUCT DATA BELOW.
3. Tick **Red (alternative product data)** if it should be red.
4. Click **OK**. The new sheet opens.

## Tips
- The text is a normal note. Select it and use [Edit](cmd:drawing.editItem) to change it, or drag it.
- A divider sheet counts in the SHEET numbers of the title block.
- The sheet is added at the end. Move it in the strip with right-click > **Move Left**.

## Where it is
{{ui:DRAWING › DRAWING › SHEET}} (in the group's menu)

{{show:dw.dividerSheet}}
