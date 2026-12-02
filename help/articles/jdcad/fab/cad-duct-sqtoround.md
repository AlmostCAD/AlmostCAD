---
program: jdcad
area: DESIGN
kind: command
commands: [duct.sqToRound]
keywords: [square to round, sq to rd, rect to round, transition to round, s2r, square to round transition]
related: [cad-guide-duct-fittings, cad-duct-list, cad-duct-flats]
order: 30
---
# Square to Round

Square to Round makes a transition from a rectangular opening to a round one.

## How to use it
1. Click **Square to Round**.
2. To add it to a run, click the open end of a duct in **Connect To**. The sizes and the Side A connector follow that opening, and the run stays attached when a fitting upstream changes. A fitting you place next picks up the last open end on its own.
3. To start a new run, leave **Connect To** empty (or click a sketch point or vertex) and pick the **Flow Direction**.
4. Type the sizes. Every size is a parameter, so you can type a formula or link it to your own.
5. Set the connectors, seam, gauge and quantity, then click OK.

The window shows a line under the connectors about which side is the slip side and which takes the drive, and a note if the opening you picked is the wrong shape for this fitting.

## Options
| Option | What it does |
| --- | --- |
| Rotate | Turns the fitting 0, 90, 180 or 270 degrees around its flow line. |
| Shop fitting # | The shop's fitting number (see below). |
| Base Width | A length. Starts at 20 in. |
| Base Depth | A length. Starts at 12 in. |
| Round Dia | A length. Starts at 12 in. |
| Height | A length. Starts at 12 in. |
| Round Offset X | A length. Starts at 0 in. |
| Round Offset Y | A length. Starts at 0 in. |
| **Side A**, **Side B** | The connector on each opening: Slip & Drive, TDC, TDF, Ductmate, 2" Pocket, Pocket Lock, Bar Slip, Hammer Lock, Clinch Lock, 1/2" Hem, 3/4" Edge, Flange out, Flange in, Raw. |
| Side A Flange Depth, Side B Flange Depth | How deep the flange is. Each shows when that side is **Flange out** or **Flange in**. |
| Seam | Pittsburgh, Large Pittsburgh, Button punch snaplock, Butt weld, Grooved, Lap weld, 1/2" Lap (sq2r). |
| Drive On | Which sides take the drive: **Auto (shorter side)**, **Width sides**, **Depth sides**. |
| Material | Galvanized, Stainless, Aluminum, Black Iron. |
| Gauge | The gauge list for that material, with the thickness shown. |
| Quantity | How many you need. |

Set **Round Offset X** and **Round Offset Y** to put the round end off center. Side B is the round end.

## Shop fitting numbers
The **Shop fitting #** list holds 14 numbers for this fitting: 133, 134, 135, 136, 137, 138, 139, 344, 345, 346, 347, 348, 349, 350. Pick one to match the number on your old paperwork. The number goes on the fitting list and the job.

## Tips
- This fitting is AlmostCAM's own pattern. Seam, connector and notch allowances are worked out in AlmostCAM from your shop standards, not by AlmostCAD, and no allowance numbers are shown here.
- Open [Duct Fittings](cmd:duct.list) to see this fitting in the job, and [Flat Patterns (AlmostCAM)](cmd:duct.flats) to see its blanks.
- More on the whole duct workflow in [Duct fittings in DESIGN](help:cad-guide-duct-fittings).

## Where it is
{{ui:DESIGN › DUCT › RECT}}

{{show:duct.sqToRound}}
