---
program: jdcad
area: DESIGN
kind: command
commands: [duct.jductcam]
keywords: [y branch, hood, plenum, damper, access door, offset, curb, special fitting, jductcam fitting, any fitting, wye, pants]
related: [cad-guide-duct-fittings, cad-duct-send, cad-duct-startjd, cad-duct-flats]
order: 140
---
# AlmostCAM Fitting

AlmostCAM Fitting places any fitting AlmostCAM can cut, such as Y branches, hoods, plenums, dampers, access doors and offsets, with AlmostCAM's own 3D shape of it.

## How to use it
1. Start AlmostCAM if it isn't running. The dialog has a **Start AlmostCAM** button for that.
2. Click **AlmostCAM Fitting**.
3. In **Find**, type part of a name (the box says "y branch, damper, hood…"). The **Fitting** list narrows. Each row shows the name, its mark in brackets if it has one, and the shape. Examples: Y branch (YB), Plenum box (PLENUM), Rect damper sleeve (DMPSL), Rect damper box (DMPBX), Straight, access door (ACCDR).
4. Pick the fitting. The size boxes change to that fitting's own fields.
5. Optional: click a sketch point or vertex as the **Start Point** (the origin if you skip it), then pick **Flow Direction** and **Rotate**.
6. Type the sizes. A moment later the line "Asking AlmostCAM for its 3D…" shows while AlmostCAM draws it.
7. Pick the **Material**, **Gauge** and **Quantity** under **Material & Quantity**, then click OK.

## Options
| Option | What it does |
| --- | --- |
| Find | Narrows the Fitting list. |
| Fitting | Which AlmostCAM fitting. |
| Start Point | Where it goes (optional). |
| Flow Direction | **+X**, **−X**, **+Y**, **−Y**, **+Z (up)** or **−Z (down)**. |
| Rotate | 0, 90, 180 or 270 degrees. |
| Size fields | Width, Depth, Diameter, Length, Angle, Offset and so on, named the way AlmostCAM names them. |
| Material, Gauge, Quantity | The metal and the count for the job. |

## If AlmostCAM isn't running
The dialog shows "AlmostCAM is not running: its 3D and its checks need it (Start AlmostCAM)". You can't place a new fitting until it answers, because its shape comes from AlmostCAM. A fitting already in the design keeps the 3D it was saved with, so the design still opens. To edit it, start AlmostCAM first.

If AlmostCAM has no shape for a fitting yet, it draws a stand-in box and says so.

## Tips
- The fitting goes to AlmostCAM with the rest of the duct job. See [Duct Fittings](cmd:duct.list).
- AlmostCAM's list of fittings is the live one when it runs. Without it AlmostCAD uses its saved copy of the list.
- Allowances, notches and seams are AlmostCAM's. See [Duct fittings in DESIGN](help:cad-guide-duct-fittings).
- Not in the web version, which has no AlmostCAM.

## Where it is
{{ui:DESIGN › DUCT › ALMOSTCAM}}

{{show:duct.jductcam}}
