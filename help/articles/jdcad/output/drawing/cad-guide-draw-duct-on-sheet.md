---
program: jdcad
area: DRAWING
kind: guide
commands: [dw.duct, dw.ductFitting, dw.flex, dw.airDevice, dw.unit, dw.extend, dw.branch, dw.fill, dw.ductPaste]
keywords: [draw duct on the sheet, draw duct on the plan, duct on the shop drawing, dt, df, da, fd, at, me, f2e, fill between two ends, connector, plus, orange ring, open end, drag end, connect ends, stretch duct, type a length, typed length, length and angle, duct fitting on sheet, air terminal, air device on sheet, mechanical equipment, unit on sheet, flex on sheet, extend on sheet, add branch on sheet, copy paste duct, duct tab drawing]
related: [cad-guide-fix-duct-on-sheet, cad-dw-duct, cad-dw-fill, cad-guide-takeoff-draw, cad-guide-takeoff-connectors, cad-guide-shop-drawings-takeoff]
order: 5
---
# Draw duct on the sheet

On a shop drawing's duct plan, you draw and place duct with the same tools TAKEOFF has. Each tool works right on the sheet, and each change goes into the takeoff. TAKEOFF, the labels, the piece numbers and what AlmostCAM is sent all follow.

The design needs its takeoff, and the sheet needs a duct plan. On a sheet without one, a tool says "This sheet has no duct plan: open a sheet with one (or put one on it: CREATE > Duct Plan)".

## The DUCT tab
DRAWING has a second tab, **DUCT**:

| Group | What is in it |
| --- | --- |
| HVAC | Duct, Duct Fitting, Add Accessory, Flex Duct, Air Device. The menu adds Unit, Tee Up (Riser) and Tee Down (Drop). |
| RECT | DESIGN's rectangular duct tools by the same names and pictures: Straight Duct, Radius Elbow, Square Throat & Heel Elbow, Transition / Offset, Square to Round and Rect Tee. The menu adds Square Throat Elbow, Boot, Rect Cross, Rect Tap Collar, End Cap, Tee Up and Tee Down. |
| ROUND | DESIGN's round duct tools: Round Duct, Gored Elbow, Round Reducer and Round Tee. The menu adds Round Lateral, Round Cross and Round End Cap. |
| EQUIPMENT | Air Device and Unit. The menu adds Flex Duct. |
| EDIT | Fill Between Two Ends, Extend, Add Branch, Split Duct. The menu adds Copy Duct, Paste Duct, Disconnect and Delete. |

Each tool is the TAKEOFF tool that does the same job. Its window, its clicks and its messages are the same.

## Draw duct
1. Click **Duct**, or type **DT**. The **DUCT** window opens with the **Size** and the **System**.
2. Click where it starts. On a duct, it taps on. Near an open end, it carries that line on at that end's size. At a unit's end, it starts from the unit. Anywhere else, it starts free.
3. Move the pointer. The duct it would make is drawn in orange on the plan, with its elbows.
4. Click each turn. Turns go in 15° steps. Hold **Shift** for any angle.
5. To finish, click on a duct, an open end, a box, a unit or an air device. It connects there. Or press **Enter** to end it free.

**Backspace** takes the last point back. **Esc** stops, and nothing is drawn.

### Type a length
While you draw, type a length and press **Enter**. The next point goes that far along, the way the pointer points. The hint shows what you type.

- 10' 6", 3'-4" and 42" all work. A number on its own is inches.
- Add **<** and an angle to give the way too: **10'<45** goes 10' at 45°. The angle is in degrees from the plan's right, counter-clockwise.
- **Backspace** takes the last key back.

You can type a length in TAKEOFF's Duct, Extend and Add Branch too.

### The cue on the leg
On the duct plan the leg you draw shows the level and plumb cue, worked out from the plan's own X and Y (the plan may be turned on the sheet):
- Exactly level: the leg is red, a dashed red line runs on to the edge of the plan, and a **Horizontal** symbol sits beside it. Exactly plumb: green, with a **Vertical** symbol.
- A turn of exactly 90° from the leg before shows the **Perpendicular** symbol in the corner.
- The length and the angle (0 to 180 from the plan's right) are words on a dimension and an arc.
- Red and green mean level and plumb only. The lines of a duct the sheet draws, when TAKEOFF's Duct snaps to it, are orange. The cue is never printed.

## The connectors: the + at an open end
Point at a piece, or pick it. Its connectors show on the plan. A free one, such as an open end, is an orange ring with a **+**. A connected one is a small grey dot.

- **Click** the + of an open end to draw duct on from it.
- **Drag** an open end onto another open end, a duct, a box, a unit or an air device to connect it there. What it would make is drawn in orange while you drag, and the hint says what letting go does.
- **Drag** an open end and let go where there is nothing: the straight at that end gets longer or shorter. Hold **Alt** to move the end anywhere, with nothing connected.
- A picked air device with nothing feeding it has a + too: click it to start Flex, or drag it onto a duct or a duct's end for flex from there.

## Fill Between Two Ends (F2E)
1. Click **Fill Between Two Ends**, or type **F2E**. Every open or capped end shows its +. Pick one of those.
2. Click the first end, then the end to join it to. While you point at the second end, the duct that would join them is drawn in orange.
3. Click. The two lines are now one.

When the two ends are in line, the join is a straight, or a jog of two elbows. When their lines cross, one elbow joins them. Otherwise the duct goes round with square turns, the fewest it takes. The new duct is the size of the first end. Where the second end is another size, the transition goes in by itself.

**Backspace** lets go of the first end, to pick another.

## Fittings, air devices, units and flex
- **Duct Fitting** (DF) places a fitting where you point: an elbow on an open end, a tap, a tee or a Y, a transition, an offset or a damper on a straight, or a cap, a riser or a drop on an end.
- The **RECT** and **ROUND** tools place one fitting each. Hover an open end, or click on a straight, as their tooltips say.
- **Add Accessory** (DA) puts a damper or another accessory in a straight where you click.
- **Air Device** (AT) puts in a diffuser or grille. Pick its type from the schedule in its window, then click where it goes. Click again for more. **OK** or **Esc** ends it. **Cancel** in its window takes back the ones you put in.
- **Unit** (ME) puts in a fan coil, a unit ventilator, a fan or another unit.
- **Flex Duct** (FD): click the air device, or have it picked, then click the duct it comes off.
- **Extend** draws more duct from an end. **Add Branch** taps a new branch on a straight where you click, then you draw where it runs.
- **Tee Up (Riser)** and **Tee Down (Drop)** go on a straight.

## Copy and paste duct
1. Pick a piece, and press **Ctrl+C**. Its whole duct line is copied.
2. Point where it goes, and press **Ctrl+V**. The copy follows the pointer.
3. Click to put it there. **Enter** puts it where it is. The copy comes in unconnected: drag its ends onto a duct.

## The right-click
- On a straight at an open or capped end of its line: **Draw Duct from Here** and **Fill Between Two Ends**, from the end nearer where you clicked.
- On a straight: **Add Branch Here**. The branch starts where you right-clicked.
- On an air device: **Flex to a Duct**, and **Put on Duct** when it is not a wall device.
- **Copy** when a duct is picked, and **Paste** once something is copied.
- On the plan where there is no duct: **Duct**, **Duct Fitting**, **Flex Duct**, **Air Device**, **Unit** and **Fill Between Two Ends**. **Paste Duct** shows once something is copied.
- While a tool runs: **Cancel**, and **OK** when the tool can finish.

## The keys
Type the letters one right after the other:

| Keys | Does |
| --- | --- |
| DT | Duct |
| DF | Duct Fitting |
| DA | Duct Accessory (Add Accessory) |
| FD | Flex Duct |
| AT | Air Terminal (Air Device) |
| ME | Mechanical Equipment (Unit) |
| F2E | Fill Between Two Ends |
| DE | Delete |
| SL | Split Element (Split Duct) |

## Good to know
- Every tool's change is one step in Undo, in TAKEOFF and on the sheet.
- Only the part of the plan the sheet shows takes clicks. An end outside the crop has no +.
- On a shop drawing, Duct does not snap to the takeoff's PDF sheet. TAKEOFF's Duct still does.
- To move, copy, turn, mirror or line up duct, see [Move and change duct on the sheet](help:cad-guide-modify-duct-on-sheet).

## Where it is
{{ui:DRAWING › DUCT}}, the keys above, and the right-click on the duct plan

{{show:dw.duct}}
