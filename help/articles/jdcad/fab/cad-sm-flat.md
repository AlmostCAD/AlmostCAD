---
program: jdcad
area: DESIGN
kind: command
commands: [sm.flat]
keywords: [unfold, flat layout, blank, developed, flat pattern, plasma blank]
related: [cad-guide-flat-patterns, cad-sm-exportdxf, cad-flat-exportdxf, cad-flat-finish, cad-sm-unfold]
order: 40
---
# Create Flat Pattern

Create Flat Pattern unfolds a sheet metal body into its flat blank, so you can see the size and the bends and send it to the plasma table.

## How to use it
1. Click **Create Flat Pattern**.
2. Click one face of the sheet metal body. That face is the **stationary face**: it stays put and the rest unfolds around it. The status line says "Select the stationary face of a sheet metal body (it stays in place; the rest unfolds)".
3. AlmostCAD switches to the **FLAT PATTERN** tab and shows the blank with a card of its size.
4. Click [Finish Flat Pattern](cmd:flat.finish) to go back to the model.

If you already have a face of the sheet body selected, it goes straight in.

Other ways in:
- Right-click a sheet metal body and pick **Create Flat Pattern**.
- Double-click a row under **Flat Patterns** in the Browser.

## What you see
- The blank, with the bend lines drawn on it: green for **Bend up**, orange for **Bend down**.
- A card: size across, the rule name, T (thickness), K, the number of bends, and a table of each bend: **#**, **Dir**, **Angle**, **Radius**, **BA** (bend allowance).
- Warnings in the card if something is wrong, for example "The flat pattern overlaps itself" or "A closed (360°) bend needs a rip before it can be flattened".

## Tips
- With no sheet metal body, AlmostCAD says "There are no sheet metal bodies. Use Flange or Convert to Sheet Metal first."
- The flat pattern follows the part. Change the part and the blank updates.
- If a box won't unfold, [Rip](cmd:sm.rip) the corners first.

## Where it is
{{ui:DESIGN › SHEET METAL › CREATE}}

{{show:sm.flat}}
