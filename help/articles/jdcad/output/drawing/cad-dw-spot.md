---
program: jdcad
area: DRAWING
kind: command
commands: [dw.spot]
keywords: [spot elevation, elevation, bottom of duct, top of duct, BOD, TOD, center line elevation, height, finished floor, EL]
related: [cad-dw-dim, cad-dw-tag, cad-guide-duct-labels]
order: 144
---
# Spot Elevation

Spot Elevation writes a duct's height on a duct plan where you click it: its top, its bottom, both, or its center line. Heights are from the finished floor, written to the half inch (10'-4"). It follows the duct: change the duct's height or size, here or in TAKEOFF, and the words change with it.

## How to use it
1. Click **Spot Elevation**, or type EL on the sheet.
2. In the SPOT ELEVATION box, pick **Display Elevations**:
   - **Actual (Selected) Elevation**: the duct's center line where you click, written CL=.
   - **Top Elevation**: the top of the duct, written T=.
   - **Bottom Elevation**: the bottom of the duct, written B=.
   - **Top & Bottom Elevation**: both, the top over the bottom.
3. Turn **Leader** on or off. With a leader, you can turn **Shoulder** on or off too. Pick a **Text Orientation**: Horizontal, or Vertical to read from below.
4. Point at a duct on a duct plan. It lights up, and a preview of its height shows beside the spot on the duct.
5. Click the duct. With no leader the words go right beside the point. With a leader, move the pointer and click again where the words go.

Each spot elevation is one step in Undo. Keep clicking ducts for more, and click **Done** when you are through. {{key:Esc}} lets go of a duct you just clicked, and {{key:Esc}} again stops. Press the Spacebar while placing to switch Horizontal and Vertical.

## Change one
Double-click a spot elevation to change what it shows, its leader, its shoulder and its orientation. **Single/Upper Value Prefix** and **Suffix** go before and after the first height, and **Lower Value Prefix** and **Suffix** before and after the bottom one of Top & Bottom. Leave a prefix empty for the usual T=, B= or CL=. Put a space in it for no prefix at all.

Drag a spot elevation's words to move them. The leader stays on the duct.

## Good to know
- Only duct can be clicked. Air devices, boxes and units are left out.
- If the duct is deleted, the spot elevation keeps the last heights it showed. Undo the delete and it goes back on the duct.
- If the duct is split or gets a new bend, the spot elevation stays where it was on it.
- A spot elevation prints in the PDF and goes out in the DXF with the dimensions.

## Where it is
{{ui:DRAWING › DUCT › ANNOTATE}} · {{ui:DRAWING › DRAWING › DIMENSIONS}} · type EL on the sheet (on the DRAFT tab EL is Ellipse)

{{show:dw.spot}}
