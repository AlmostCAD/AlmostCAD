---
program: jdcad
area: DESIGN
kind: command
commands: [duct.list]
keywords: [duct takeoff, duct list, fitting list, duct schedule, job number, nest preview, duct weight]
related: [cad-guide-duct-fittings, cad-duct-send, cad-duct-flats, cad-duct-jductcam]
order: 100
---
# Duct Fittings

Duct Fittings lists every duct fitting in the design as a takeoff, with sizes, connectors, seams and weights. The same window sends the job to AlmostCAM.

## How to use it
1. Click **Duct Fittings**. The **DUCT FITTINGS** window opens. You can leave it open while you work; it refreshes as the design changes.
2. Type the **Job #**. If you leave it blank, the job is called 0000.
3. Read the table. One row per fitting: **Mark**, **Shop fitting #**, **Fitting**, **Size**, **Side A**, **Side B**, **Seam**, **Gauge**, **Material**, **Qty**, **Wt (lb)** and **Area (sf)**, with totals at the bottom.
4. Click a row to select that fitting in the model. Double-click a row to edit the fitting.

## Buttons
| Button | What it does |
| --- | --- |
| Flat Patterns… | Opens the shop blanks of the selected row from AlmostCAM. See [Flat Patterns (AlmostCAM)](cmd:duct.flats). |
| Preview Nest | Asks AlmostCAM to nest the whole job and draws the sheets with how full each is. |
| Generate in AlmostCAM | Has AlmostCAM write the job's cut programs, DXF, labels and report, then shows you the folder. It needs an AlmostCAM license. |
| Save Job File… | Saves the job as an AlmostCAM job file (.json). The default name is the job number plus "-job". |
| Close | Closes the window. |

A line at the top shows whether AlmostCAM is running. If it isn't, click **Start AlmostCAM**.

## Tips
- Weights and areas come from the modeled metal. Seams, connectors and allowances are AlmostCAM's. The window shows none of them as numbers.
- A fitting AlmostCAM can't cut is left out of the nest and the job, and the window names it.
- If AlmostCAM says "neutral shop standards (VERIFY before cutting)", it has no shop profile loaded yet.
- The web version shows the list only. The nest, Generate and the job file need the desktop suite with AlmostCAM.
- See [Duct fittings in DESIGN](help:cad-guide-duct-fittings).

## Where it is
{{ui:DESIGN › DUCT › INSPECT}}

{{show:duct.list}}
