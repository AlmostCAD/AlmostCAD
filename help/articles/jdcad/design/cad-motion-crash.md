---
program: jdcad
area: DESIGN
kind: command
commands: [motion.crash]
keywords: [collision, interference, clash, check motion, parts hit, run into, collision detection, clearance, close call, gap, clearance report, csv]
related: [cad-motion-study, cad-fab-check, cad-guide-motion]
order: 155
---
# Crash Check

Crash Check runs a motion study and finds the parts that run into each other while they move. It tells you which parts, when, and by how much. It also lists the close calls: parts that come closer than the **Clearance** you set without hitting.

## How to use it
1. Make a [Motion Study](cmd:motion.study) first.
2. Click **Crash Check** (open the menu under **MOTION**). You can also press **Crash Check** in the Sliders panel.
3. The CRASH CHECK window lists the crashes in three columns: **Parts**, **When** and **How much**. Under them come the close calls, for example "closest at 50 % of Run" and "1/8" apart".
4. Click a row to select both parts and move the study to that moment. Double-click a row to zoom in on it.
5. Fix the design, then click **Re-check**. Click **Close** when you are done.

## Clearance and the report
- **Clearance** (at the top, 1/4" to start) is how close two parts that move against each other may come before it is listed. Type another length and press {{key:Enter}} or **Re-check**. AlmostCAD remembers it. 0 turns the close calls off.
- Parts that touch the whole way (a pin in its bore, a slide on its rail) are a fit, not a close call.
- **Export CSV…** saves the crashes and close calls as a spreadsheet: the parts, when, the overlap or the gap.

## Tips
- AlmostCAD checks 61 positions along the study (60 steps).
- Parts that only touch are not crashes. Parts have to overlap.
- Use **Re-check** after each change to see if the crash is gone.
- For crashes in a model that does not move, [Fab Check](cmd:fab.check) has a "Parts run into each other" check.

## Where it is
{{ui:DESIGN › SOLID › MOTION}} (open the menu under the group name)

{{show:motion.crash}}
