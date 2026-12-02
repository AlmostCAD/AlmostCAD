---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.hangerSettings, dw.hangerSettings, takeoff.hangersShow]
keywords: [hanger settings, hanger spacing, trapeze or strap, strut or angle, smallest rod, rod size, beam clamp, upper attachment, show hangers, hide hangers]
related: [cad-guide-takeoff-hangers, cad-guide-takeoff-standards, cad-takeoff-layouthangers]
order: 278
---
# Hanger Settings…

Opens Takeoff Standards at **Hangers**: what your shop hangs duct with. Your [Hanger Tables…](cmd:takeoff.hangerTables) size each hanger. These are the choices the tables leave to the shop.

## How to use it
1. Click **Hanger Settings…**. **PREFERENCES** opens on Takeoff Standards, at Hangers.
2. Pick or type a new value. A typed box left blank uses the standard shown in it.
3. Click **OK**.
4. Click [Lay Out Hangers](cmd:takeoff.layoutHangers) to hang the duct again with them.

## The rows
| Row | What it sets |
| --- | --- |
| Rectangular and flat oval duct | **Trapeze** (two rods and a strut or angle under the duct, standard) or **Straps** (a pair up its sides) |
| Rectangular spacing | 10, 8, 5 or 4 ft (8 ft standard); your rectangular table needs a column for it |
| Round duct | **A band and a rod** (standard; over 36" it is two rods on a trapeze) or **Straps** |
| Round spacing (12 ft at most) | 12 ft standard |
| Trapeze | **Strut**, the lightest that carries it (standard), or **Angle** |
| Smallest rod | 1/4" (standard), 3/8" or 1/2" |
| Rods out from the duct (6" max) | How far each rod stands off the duct's side (2" standard) |
| Strut past each rod | 2" standard |
| Rod past the strut | How far the rod runs under the strut (2" standard) |
| Strap past the structure | 2" standard |
| Last hanger in from a free end | 12" standard. 36" at most. |
| What holds a rod up | The word the takeoff list counts, one a rod: Upper attachment (standard), or your own, like Beam clamp |

A spacing the job's spec gives ([Read Spec…](cmd:takeoff.readSpec)) is used where it is tighter than yours.

## Show or hide the hangers
**Hangers**, in the same menu, shows or hides them in the 3D view. It is ticked while they show. It is grey until hangers are laid out.

## Where it is
{{ui:TAKEOFF › MODIFY › HANGERS}}, in the menu. In DRAWING, {{ui:DRAWING › DUCT › HANGERS}}, in the menu.

{{show:takeoff.hangerSettings}}
