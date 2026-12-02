---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.duct]
keywords: [draw duct, new duct, alt click, start over another duct, square tap, add run, add duct line, sketch duct, draw run, trace duct, snap to sheet, snap to pdf, drawn width, auto width, trace over plan]
related: [cad-guide-takeoff-draw, cad-takeoff-extend, cad-takeoff-branch, cad-guide-takeoff-connectors]
order: 210
---
# Duct

Draws new duct. The duct is shown as real duct while you place it, with its elbows, and the last click can connect it.

## How to use it
1. Click **Duct**. The **DUCT** window opens.
2. Type the **Size**: 16x12, 10Ø or 36x28 FO. Pick the **System**: Supply, Return, Exhaust, Outside air or Transfer.
3. Click where it starts:
   - on a duct: the new duct taps on it;
   - near an open end: the new duct carries that line on;
   - anywhere else: it starts there, free.
   - Hold {{key:Alt}} to start right there on nothing, even over another duct, such as a supply's point of connection that lies over an exhaust main in plan.
4. Click each turn. Turns snap to 15 degrees from the duct before it; hold {{key:Shift}} for any angle. Lengths snap to whole inches.
5. To finish, click on a duct, an open end, a box, a unit or an air device. The duct is connected there. Or press {{key:Enter}} (or **OK**) to end it free. A click on a duct's side a little off square (6" or less) slides along it, so the last leg runs square. A click back along the leg just drawn is not taken.

## The cue on the leg
- A leg that runs exactly along the plan's X (level) turns red. A dashed red line runs on past the pointer, and a **Horizontal** symbol sits beside the leg. A leg exactly along the plan's Y (plumb) is green, with a **Vertical** symbol. The 15 degree steps, {{key:Shift}} and the snap to the sheet's duct decide the leg first; the color shows only when the leg ends up level or plumb.
- A turn of exactly 90 degrees from the leg before shows the **Perpendicular** symbol in the corner.
- The length sits on a dimension beside the leg, and the angle on an arc from the plan's right, as words. The angle is 0 to 180. The hint line still says the length, and a typed length works as before.
- Red and green mean level and plumb only. The lines of the sheet's duct it snaps to are orange. None of the cue is saved or printed; it goes with the click, Esc or the end of the tool.

## Over the sheet
Where the sheet draws a duct the reading missed, trace it:
1. Hold the pointer on the drawn duct, between its two lines. Its two lines light up orange, and the point goes to the middle between them. The hint says "Starts on the sheet's duct, drawn 20" wide".
2. Click. When you have not typed a size, the size takes the drawn width. The depth does not show on a plan: type the size its label gives. Once the size is known (typed, or taken from the drawn width), only a drawn duct about that wide snaps, so a turn by a drawn elbow or beside a wider duct does not jump to the wrong lines.
3. Move along the drawn duct and click at each turn. The point stays on the duct's middle line, as drawn, with no 15 degree steps. Turning onto another drawn duct puts the corner where the two middle lines meet.
4. Hold {{key:Alt}} to place a point without snapping to the sheet.

Two lines drawn across a wider duct, such as its joint and the end of a light fixture under it, each running from one side of the duct to the other, are not taken for a duct's sides: the duct's own sides snap. A box drawn closed still snaps.

Snapping needs the sheet under the takeoff ({{ui:TAKEOFF › SHEETS › SHEET}}). It reads the sheet's lines the first time; on a big sheet that takes a few seconds.

## Keys
| Key | What it does |
| --- | --- |
| {{key:Enter}} | Ends the duct free. |
| {{key:Backspace}} | Takes the last point back. |
| {{key:Esc}} | Stops. Nothing is drawn. |
| {{key:Alt}} | Held: no snapping to the sheet's drawn ducts, and nothing connected: the click is a point where it is. |

## Tips
- The hint line shows the length of the leg and what a click would do, for example "joins R-2" or "flex to D-1".
- A duct that starts on another duct takes its system. A duct started in the open takes the system of what it ends on.
- Drawn on from a duct, the new duct passes over ducts of other systems: a click where a supply duct crosses a return places a point, it does not tap the return.
- Ended on an air device a little off the line (less than half the duct's width), the last leg runs square and the device moves onto its end.
- A new duct gets its height from AlmostCAD. If the line it carries on has heights set by hand, it takes those.
- To connect two systems on purpose, see [Two systems joining](help:cad-guide-takeoff-two-systems).

## Where it is
{{ui:TAKEOFF › MODIFY › DUCT}} · right-click list when nothing is picked

{{show:takeoff.duct}}
