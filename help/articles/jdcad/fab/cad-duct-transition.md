---
program: jdcad
area: DESIGN
kind: command
commands: [duct.transition]
keywords: [transition, reducer, rectangular reducer, offset, size change, increaser, taper]
related: [cad-guide-duct-fittings, cad-duct-list, cad-duct-flats]
order: 25
---
# Transition / Offset

Transition / Offset steps the duct from one size to another. Give it an offset to make an offset as well.

## How to use it
1. Click **Transition / Offset**.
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
| Width A | A length. Starts at 20 in. |
| Depth A | A length. Starts at 12 in. |
| Width B | A length. Starts at 14 in. |
| Depth B | A length. Starts at 8 in. |
| Length | A length. Starts at 12 in. |
| Offset X (width) | A length. Starts at 0 in. |
| Offset Y (depth) | A length. Starts at 0 in. |
| **Side A**, **Side B** | The connector on each opening: Slip & Drive, TDC, TDF, Ductmate, 2" Pocket, Pocket Lock, Bar Slip, Hammer Lock, Clinch Lock, 1/2" Hem, 3/4" Edge, Flange out, Flange in, Raw. |
| Side A Flange Depth, Side B Flange Depth | How deep the flange is. Each shows when that side is **Flange out** or **Flange in**. |
| Seam | Pittsburgh, Large Pittsburgh, Button punch snaplock, Butt weld, Grooved, Lap weld, 1/2" Lap (sq2r). |
| Drive On | Which sides take the drive: **Auto (shorter side)**, **Width sides**, **Depth sides**. |
| Pieces | **4 panels (tab + pocket)**, **Panels + cheeks**, **Wrap w/ breaks**, **4 panels (book)**. |
| Material | Galvanized, Stainless, Aluminum, Black Iron. |
| Gauge | The gauge list for that material, with the thickness shown. |
| Quantity | How many you need. |

Set **Offset X (width)** and **Offset Y (depth)** to slide the far end off the center line. Leave both at 0 for a straight-through transition. **Pieces** picks how it is built: **4 panels (tab + pocket)**, **Panels + cheeks**, **Wrap w/ breaks** or **4 panels (book)**.

## Shop fitting numbers
The **Shop fitting #** list holds 7 numbers for this fitting: 120, 121, 125, 126, 127, 128, 187. Pick one to match the number on your old paperwork. The number goes on the fitting list and the job.

## Tips
- This fitting is AlmostCAM's own pattern. Seam, connector and notch allowances are worked out in AlmostCAM from your shop standards, not by AlmostCAD, and no allowance numbers are shown here.
- Open [Duct Fittings](cmd:duct.list) to see this fitting in the job, and [Flat Patterns (AlmostCAM)](cmd:duct.flats) to see its blanks.
- More on the whole duct workflow in [Duct fittings in DESIGN](help:cad-guide-duct-fittings).

## Where it is
{{ui:DESIGN › DUCT › RECT}}

{{show:duct.transition}}
