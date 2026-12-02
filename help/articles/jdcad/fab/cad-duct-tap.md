---
program: jdcad
area: DESIGN
kind: command
commands: [duct.tap]
keywords: [tap, takeoff, collar, rect tap, take-off, tap in, branch collar]
related: [cad-guide-duct-fittings, cad-duct-list, cad-duct-flats]
order: 55
---
# Rect Tap Collar

Rect Tap Collar puts a rectangular tap collar on the face of a duct, and can cut the opening in the duct for it.

## How to use it
1. Click **Rect Tap Collar**.
2. Click the face of the duct where the tap goes ("Pick the duct face for the tap (the pick is the tap center)").
3. Type the sizes. Every size is a parameter, so you can type a formula or link it to your own.
4. Set the connectors, seam, gauge and quantity, then click OK.

The window shows a line under the connectors about which side is the slip side and which takes the drive, and a note if the opening you picked is the wrong shape for this fitting.

## Options
| Option | What it does |
| --- | --- |
| Rotate | Turns the fitting 0, 90, 180 or 270 degrees around its flow line. |
| Shop fitting # | The shop's fitting number (see below). |
| Tap Width | A length. Starts at 10 in. |
| Tap Depth | A length. Starts at 6 in. |
| Insertion Depth | A length. Starts at 2 in. |
| **Side B** | The connector on each opening: Slip & Drive, TDC, TDF, Ductmate, 2" Pocket, Pocket Lock, Bar Slip, Hammer Lock, Clinch Lock, 1/2" Hem, 3/4" Edge, Flange out, Flange in, Raw. |
| Side B Flange Depth | How deep the flange is. It shows when that side is **Flange out** or **Flange in**. |
| Seam | Pittsburgh, Large Pittsburgh, Button punch snaplock, Butt weld, Grooved, Lap weld, 1/2" Lap (sq2r). |
| Drive On | Which sides take the drive: **Auto (shorter side)**, **Width sides**, **Depth sides**. |
| Material | Galvanized, Stainless, Aluminum, Black Iron. |
| Gauge | The gauge list for that material, with the thickness shown. |
| Quantity | How many you need. |
| Cut Opening in Duct | Cuts the hole in the duct for the tap. On by default. |

You place it on a duct face, not on an open end. The spot you click is the center of the tap. Leave **Cut Opening in Duct** ticked to cut the hole in the duct.

## Shop fitting numbers
The **Shop fitting #** list holds 11 numbers for this fitting: 907, 908, 909, 931, 932, 933, 934, 971, 972, 973, 974. Pick one to match the number on your old paperwork. The number goes on the fitting list and the job.

## Tips
- This fitting is AlmostCAM's own pattern. Seam, connector and notch allowances are worked out in AlmostCAM from your shop standards, not by AlmostCAD, and no allowance numbers are shown here.
- Open [Duct Fittings](cmd:duct.list) to see this fitting in the job, and [Flat Patterns (AlmostCAM)](cmd:duct.flats) to see its blanks.
- More on the whole duct workflow in [Duct fittings in DESIGN](help:cad-guide-duct-fittings).

## Where it is
{{ui:DESIGN › DUCT › RECT}}

{{show:duct.tap}}
