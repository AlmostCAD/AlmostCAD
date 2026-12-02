---
program: jdcad
area: DESIGN
kind: guide
commands: [measure, section]
keywords: [check dimensions, how heavy, weight, mass properties, volume, center of gravity, center of mass, bounding box, section view, cut view, properties, inspect, verify size]
related: [cad-measure, cad-section, cad-material, cad-bom]
order: 10
---
# Inspect your model

Use these tools to check sizes, weights and what is inside a part. None of them change the model.

## Measure a distance or an angle
1. Click [Measure](cmd:measure) or press {{key:I}}. The MEASURE window opens.
2. Click a face, edge or corner for **Selection 1**.
3. Click another for **Selection 2**.
4. Read the **Distance** (with X, Y and Z parts). Two faces, or two edges, also give the **Angle** between them.
5. Click **Close**.

Hold {{key:Alt}} while you click to pick the whole body.

## Measure one thing
Pick just one item in Measure:
- An edge gives its **Length**, and a round edge its **Radius**.
- A face gives its **Area**.
- A body gives its **Volume**, **Weight (steel)** and **Size**.
- A corner gives its **Position**.

> Warning: The weight in Measure is always figured as steel, at 0.2836 lb per cubic inch. For the weight in the real material, use Properties below.

## See inside with a section
1. Click [Section Analysis](cmd:section).
2. Pick the **Plane**: an origin plane, a plane you made or a flat face.
3. Use **Offset** to slide the cut, and **Flip** to look from the other side.
4. Click **OK**. The section stays on while you work.
5. To turn it off, click **Section Analysis** again, or click the eye on the section row in the browser.

## Mass properties
1. Set the [Physical Material](cmd:material) on the body. See [Appearance and material](help:cad-guide-appearance-material).
2. Right-click the body in the browser and pick **Properties**.
3. Read the **Volume**, **Area**, **Weight**, **Bounding box** and **Center of mass**.
4. Type a **Part Number** if the body has one, and click **OK**. **Cancel** leaves it as it was.

The Weight uses the physical material's density. If no material is set, it uses steel. A component's Properties always figures its weight as steel.

## Part Number
- Bodies with the same Part Number and material are one line in the [Bill of Materials](cmd:bom) and a drawing's parts list, whatever their names.
- A parts list with a Part Number in it gets a **PART NUMBER** column. The Bill of Materials shows "P/N" and the number in Detail, and its CSV has a Part number column.
- A copy made by Move/Copy, Mirror or a pattern keeps the Part Number of the body it came from. Give the copy its own to change it, or clear the field to take it off.
- Setting or clearing a Part Number is one undo step.

## Check the whole design
- [Bill of Materials](cmd:bom) lists every part with its weight. See [Fab Check and the bill of materials](help:cad-guide-fab-bom).
- [Fab Check](cmd:fab.check) tests the design against shop rules.

> Tip: To check a hole spacing, click the two hole edges. Click the face or body only when you want the whole part.
