---
program: jdcad
area: DESIGN
kind: guide
commands: [appearance, material]
keywords: [color, paint, finish, powder coat, galvanized, stainless look, material, steel, aluminum, density, weight, bom material, texture, render look]
related: [cad-appearance, cad-material, cad-bom, cad-guide-inspect]
order: 11
---
# Appearance and physical material

There are two separate things. **Appearance** is how a part looks. **Physical Material** is what it is made of. Set both on every part.

## What each one does
| | Appearance | Physical Material |
| --- | --- | --- |
| Changes | Color and finish | Color, weight and the MATERIAL in parts lists |
| Key | {{key:A}} | None |
| Works on | Bodies, components and faces | Bodies |

## Set the physical material
1. Click [Physical Material](cmd:material). It is in the menu under **MODIFY**.
2. Click the bodies to change in the **Bodies** box.
3. Pick the **Material**. The list has aluminum, steel, stainless, copper alloys, plastics and rubber.
4. Click **OK**. It is one undo step.

The first choice, "None (default look)", clears it. If you picked bodies with different materials, "Keep each body's own (they differ)" leaves each as it is.

The materials in the list are:
- **Aluminum:** Aluminum 6061-T6; Aluminum 6061-T6, hard anodized; Aluminum 5052-H32; Aluminum 3003-H14.
- **Steel:** Steel; Steel 1018, cold rolled; Steel A36; Steel 4130; Steel 4140; Steel 4140, hardened; Steel 1045, hard chrome; Spring steel 1075, hardened; Galvanized steel; Steel, zinc plated; Steel, black oxide; Music wire (springs).
- **Stainless:** Stainless 304; Stainless 316.
- **Copper alloys:** Bronze 932 (bearing bronze); Bronze 673 (manganese bronze); Brass 360.
- **Plastics and rubber:** Acetal (Delrin); Bearing plastic (iglide); Nylon 6/6; UHMW polyethylene; Urethane 90A; Rubber, black; Vinyl grip, red.

The list is fixed. If your material is not on it, pick the closest one.

## Set the appearance
1. Click [Appearance](cmd:appearance) or press {{key:A}}. The APPEARANCE window opens.
2. Next to **Apply To**, pick **Bodies/Components** or **Faces**.
3. Find a look in the **LIBRARY**: **AlmostCAD Appearances**, **My Appearances** or **Favorites**. The search box finds one by name.
4. Drag the swatch onto a body or a face.

The AlmostCAD library groups its looks as metal (aluminum, steel, galvanized and plated, stainless, copper alloys and more), paint (powder coat and primer), plastic, rubber, glass and other.

The **IN THIS DESIGN** area shows the looks already used. Double-click a swatch to edit it. Right-click for more choices.

## Where it shows up
- The weight in **Properties** and in the [Bill of Materials](cmd:bom) comes from the physical material.
- The MATERIAL column in the BOM and the build sheets comes from it too.

> Tip: Appearance never changes the weight or the parts list. A part painted to look like stainless is still steel until you set its physical material.
