---
program: jdcad
area: CUT
kind: command
commands: [cut.stock]
keywords: [sheets, sheet sizes, inventory, on hand, coil, remnants, 4x8, 4x10, 5x10, sheet stock]
related: [cad-guide-cut-nesting, cad-cut-remnants, cad-cut-nest]
order: 20
---
# Stock Library

The Stock Library is the sheet stock your shop keeps: the sizes, per material and thickness, how many are on hand, and the remnants kept from earlier nests.

## How to use it
1. Click {{ui:CUT > NEST > SHEETS > Stock Library}}, or double-click **Stock** in the browser.
2. Each row is a **Size**, a **Material** (or Any), a **Thickness** (or Any) and how many are **On hand**.
3. **Add Size** adds a row; the trash button takes one off.
4. The remnants kept are listed under **REMNANTS**; the trash button takes one off.
5. Click **OK**.

## The sizes
- 48" x 96", 48" x 120" and 60" x 120" sheets.
- Coil 60" wide, cut as long as the nest needs, up to 118" on the plasma table.

The library starts with the three sheet sizes for any material and galvanized coil.

## How a nest uses it
- **On hand** blank means not counted: a nest takes as many as it needs. 0 means none: that size is not used.
- A row for one material and thickness counts over an "Any" row of the same size.
- A size the machine's table cannot hold is not used.
- Remnants of the nest's material and thickness come first when **Remnants First** is on in [Nest](cmd:cut.nest).

> Note: the library is saved in your settings, not in the design: Undo does not take it back.
