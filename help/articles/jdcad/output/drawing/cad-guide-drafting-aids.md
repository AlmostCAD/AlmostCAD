---
program: jdcad
area: DRAWING
kind: guide
commands: [dw.draftSettings, dw.mode.grid, dw.mode.gsnap, dw.mode.ortho, dw.mode.polar, dw.mode.osnap, dw.mode.otrack, dw.mode.dyn]
keywords: [snaps, object snaps, osnap, snap override, se, sm, si, sc, sp, st, sn, sq, sx, so, ss, endpoint, midpoint, intersection, center, quadrant, tangent, perpendicular, nearest, node, extension, parallel, apparent intersection, tab, ortho, f8, polar, polar tracking, f10, otrack, tracking, f11, dynamic input, dyn, f12, grid, f7, grid snap, snap mode, f9, f3, status bar, drafting settings, duct snaps]
related: [cad-guide-draft-on-sheet, cad-guide-modify-drafting, cad-dw-draftsettings]
order: 9
---
# Snaps, ORTHO, POLAR and the grid

The drafting tools catch points. The toggles at the bottom right of the sheet are the status bar: **GRID**, **SNAP**, **ORTHO**, **POLAR**, **OSNAP**, **OTRACK** and **DYN**. A lit toggle is on. The gear opens the **Drafting Settings**. What you set is kept for next time.

## The object snaps (OSNAP, F3)
The pointer catches a point near it, and a small mark with its name shows what it caught:

- **Endpoint** and **Midpoint**: drafting's ends and middles, a view's corners and the middles of its longer lines.
- **Center** and **Quadrant**: the centers of circles and arcs, and the four quadrants of a full circle.
- **Node (points)**: point marks, a symbol's insertion point, where a construction line or ray starts, and a duct plan's air devices, boxes and units.
- **Intersection**: where two lines, arcs or circles cross.
- **Extension**: on past a line's or an arc's end.
- **Perpendicular** and **Tangent**: square to a line, or touching a circle or arc, from the point you drew from.
- **Nearest**: the closest point on a line, arc or circle.
- **Apparent Intersection**: where two lines would cross if they ran on.
- **Parallel**: along a line that runs the same way as one you pointed at.

Extension and Parallel work from a line or arc the pointer has rested on for a moment. Parallel also needs the point you drew from. Apparent Intersection works between lines you rested on or point at.

On a duct plan the pointer also catches the duct itself: its center lines, with their ends, bends and middles, and the duct's walls and the background's lines.

**F3** turns the object snaps off and on. **Tab** steps through the snaps under the pointer (**Shift+Tab** goes back).

## Snap to one thing for the next click
In a tool, type **S** and a letter. The next click snaps to that one thing only:

| Keys | Snaps to | Keys | Snaps to |
| --- | --- | --- | --- |
| SE | Endpoint | SM | Midpoint |
| SI | Intersection | SC | Center |
| SP | Perpendicular | ST | Tangent |
| SN | Nearest | SQ | Quadrant |
| SX | Points | SO | Nothing (no snap) |

**SS** puts every snap back before the click.

## ORTHO (F8) and POLAR (F10)
- **ORTHO** holds each point straight across or straight up and down from the last one.
- **POLAR** catches the angles at the **Increment Angle** of the Drafting Settings (45° to start), with a gray dotted guide line. At 0° and 90° the line takes the level red or plumb green of the [level and plumb cue](help:cad-guide-draft-on-sheet) instead.
- Turning one on puts the other off.
- With both off, a line within 2° of flat, upright or 45° is eased onto it, as before.
- **Shift** still holds a line straight while you press it.

## OTRACK (F11)
Rest the pointer on a snap point for a moment, and a small gray cross marks it. Lines run straight across and up and down from it (and at the polar angles, with POLAR on). Move along one, and the pointer follows it. Where lines from two marked points cross, the pointer catches that point. Rest on a marked point again to let it go. The marks clear after each click. OTRACK needs the object snaps on.

## DYN (F12)
A box beside the pointer shows the length and angle from the last point. On the tools with the level and plumb cue, the length sits on the cue's length dimension and the angle on its arc (0° to 180°, on the side the pointer is on), and the arc and dimension show only while DYN is on. What you type shows there too, and **Tab** goes on from a length to its angle (10'<45). On a drawing sheet, F12 is Dynamic Input. Elsewhere in the desktop app, F12 and **Ctrl+Shift+I** still open the developer tools.

## GRID (F7) and SNAP (F9)
- **GRID** shows dots on the paper at the **Spacing** of the Drafting Settings (1/4" of paper to start, which is a foot on a 1/4" = 1'-0" plan).
- Every fifth dot is darker.
- When you zoom out, the dots thin out so they never crowd.
- **SNAP** puts the pointer on the nearest grid point when no object snap, tracking line or angle holds it.

{{show:dw.draftSettings}}
