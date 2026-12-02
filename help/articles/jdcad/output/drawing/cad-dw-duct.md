---
program: jdcad
area: DRAWING
kind: command
commands: [dw.duct]
keywords: [draw duct, duct on the sheet, new duct, dt, duct plan, carry on, tap on, type length, length and angle]
related: [cad-guide-draw-duct-on-sheet, cad-dw-fill, cad-takeoff-duct, cad-guide-fix-duct-on-sheet]
order: 30
---
# Duct

Draws new duct on a shop drawing's duct plan. It is TAKEOFF's [Duct](cmd:takeoff.duct), working on the sheet, and the duct goes into the takeoff. Its keys are DT.

## How to use it
1. Open a design with its takeoff, then a shop drawing sheet with a duct plan.
2. Click **Duct**, or type **DT**. The **DUCT** window opens. Type the **Size** (16x12, 10Ø, 36x28 FO) and pick the **System**.
3. Click where it starts. On a duct, it taps on. Near an open end, it carries that line on at that end's size. At a unit's end, it starts from the unit. Anywhere else, it starts free.
4. Click each turn, or type a length and press **Enter**. The duct it would make is drawn in orange as you go.
5. Click on a duct, an open end, a box, a unit or an air device to end it there, connected. Or press **Enter** to end it free.

## Good to know
- Turns go in 15° steps. Hold **Shift** for any angle.
- A typed length goes the way the pointer points: 10' 6", 3'-4", 42". Add **<** and an angle for the way too: 10'<45.
- **Backspace** takes the last point back. **Esc** stops, and nothing is drawn.
- Click the orange + at a picked duct's open end to draw on from it.
- The new duct is one step in Undo. TAKEOFF, the labels and the piece numbers follow.

## Where it is
{{ui:DRAWING › DUCT › HVAC}} · the keys DT · the plan's right-click

{{show:dw.duct}}
