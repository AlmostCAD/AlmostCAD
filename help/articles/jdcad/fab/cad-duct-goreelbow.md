---
program: jdcad
area: DESIGN
kind: command
commands: [duct.goreElbow]
keywords: [gore elbow, round elbow, segmented elbow, ell, 45, 90, round ell]
related: [cad-guide-duct-fittings, cad-duct-list, cad-duct-flats]
order: 70
---
# Gored Elbow

Gored Elbow makes a round elbow built from gores (segments).

## How to use it
1. Click **Gored Elbow**.
2. To add it to a run, click the open end of a duct in **Connect To**. The sizes and the Side A connector follow that opening, and the run stays attached when a fitting upstream changes. A fitting you place next picks up the last open end on its own.
3. To start a new run, leave **Connect To** empty (or click a sketch point or vertex) and pick the **Flow Direction**.
4. Type the sizes. Every size is a parameter, so you can type a formula or link it to your own.
5. Set the connectors, seam, gauge and quantity, then click OK.

The window shows a line under the connectors about which side is the slip side and which takes the drive, and a note if the opening you picked is the wrong shape for this fitting.

## Options
| Option | What it does |
| --- | --- |
| Turn | Which way the elbow turns: **Right (toward width)**, **Up (toward depth)**, **Left** or **Down**. |
| Shop fitting # | The shop's fitting number (see below). |
| Diameter | A length. Starts at 12 in. |
| Sweep | An angle. Starts at 90 deg. |
| Gores | A count. Starts at 5. |
| Throat Radius | A length. Starts at 6 in. |
| **Side A**, **Side B** | The connector on each opening: Slip & Drive, TDC, TDF, Ductmate, 2" Pocket, Pocket Lock, Bar Slip, Hammer Lock, Clinch Lock, 1/2" Hem, 3/4" Edge, Flange out, Flange in, Raw. |
| Side A Flange Depth, Side B Flange Depth | How deep the flange is. Each shows when that side is **Flange out** or **Flange in**. |
| Seam | Pittsburgh, Large Pittsburgh, Button punch snaplock, Butt weld, Grooved, Lap weld, 1/2" Lap (sq2r). |
| Material | Galvanized, Stainless, Aluminum, Black Iron. |
| Gauge | The gauge list for that material, with the thickness shown. |
| Quantity | How many you need. |

Set the angle in **Sweep**, the number of **Gores** and the **Throat Radius**. Use **Turn** to point it right, up, left or down.

## Shop fitting numbers
The **Shop fitting #** list holds 5 numbers for this fitting: 303, 304, 309, 310, 365. Pick one to match the number on your old paperwork. A gored elbow number also sets the sweep (303 and 304 are 90 deg; 309, 310 and 365 are 45 deg). The number goes on the fitting list and the job.

## Tips
- This fitting is AlmostCAM's own pattern. Seam, connector and notch allowances are worked out in AlmostCAM from your shop standards, not by AlmostCAD, and no allowance numbers are shown here.
- Open [Duct Fittings](cmd:duct.list) to see this fitting in the job, and [Flat Patterns (AlmostCAM)](cmd:duct.flats) to see its blanks.
- More on the whole duct workflow in [Duct fittings in DESIGN](help:cad-guide-duct-fittings).

## Where it is
{{ui:DESIGN › DUCT › ROUND}}

{{show:duct.goreElbow}}
