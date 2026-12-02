---
program: jdcad
area: DESIGN
kind: guide
keywords: [duct, shop fitting number, shop fitting #, fitting number, damper, accessories, ductwork, send to cam, nest, allowances, seams, connectors, almostcam not running]
related: [cad-duct-straight, cad-duct-list, cad-duct-jductcam, cad-duct-send, cad-duct-flats, cad-duct-startjd, suite-ctrl-k]
order: 30
---
# Duct fittings in DESIGN

This guide models a duct run on the **DUCT** tab, picks fittings by shop fitting number, and sends the job to AlmostCAM.

> Note: AlmostCAM owns every cutting number: seam allowances, connector allowances, notches, nesting and G-code. AlmostCAD sends AlmostCAM the sizes, connectors, seam, gauge, material and quantity, and shows you what AlmostCAM gives back. It doesn't show or work out allowances itself. Set them in AlmostCAM's shop standards.

## 1. Start AlmostCAM
AlmostCAD can place fittings without it, but the blanks, the nest and the cut programs come from AlmostCAM.
1. Click [Start AlmostCAM](cmd:duct.startJd). A message says "AlmostCAM <version> is running".
2. If it can't start, open **Preferences**, go to **Duct** and set the **AlmostCAM folder**.

## 2. Place the first fitting
1. Click a fitting on the **RECT** or **ROUND** group, for example [Straight Duct](cmd:duct.straight).
2. Leave **Connect To** empty (or click a sketch point), pick the **Flow Direction**, and type the sizes.
3. Pick the connectors, seam, **Material**, **Gauge** and **Quantity**. Click OK.

## 3. Add the next fittings
1. Click the next fitting, for example [Radius Elbow](cmd:duct.radiusElbow).
2. Click the open end of the last fitting in **Connect To**. If you do nothing, AlmostCAD offers the open end of the last one you placed.
3. The sizes and the Side A connector follow that opening. Use **Turn** on elbows to point them.

Open ends show as outlines: Side A in orange and Side B in blue.

## 4. Pick a fitting by its shop fitting number
Your old paperwork uses shop fitting numbers. AlmostCAD knows them.
1. Press {{key:S}} to open the command search, or press {{key:Ctrl+K}} (the hub's search).
2. Type the number, for example 151. A row appears: "Shop fitting # 151 · Square Throat / Radius Heel Elbow".
3. Press {{key:Enter}}. The fitting opens with that number already chosen. Gored elbow numbers set the sweep too (303 and 304 are 90 deg; 309, 310 and 365 are 45 deg).

A number AlmostCAD has no pattern for yet shows grayed with "No AlmostCAD pattern for this shop fitting yet". Not every number has one.

Inside a fitting's window, the **Shop fitting #** list does the same job. The number goes on the [Duct Fittings](cmd:duct.list) table.

## 5. Specials, dampers and accessories
For a fitting that isn't on the RECT and ROUND groups, use [AlmostCAM Fitting](cmd:duct.jductcam). Type in **Find**: y branch, hood, plenum, damper, access door. Examples in the list include Y branch (YB), Plenum box (PLENUM), Rect damper sleeve (DMPSL), Rect damper box (DMPBX) and Straight, access door (ACCDR). The mark in brackets is AlmostCAM's mark for the piece.

Bought items such as fire dampers, backdraft dampers and bought access doors are listed with the job and are never cut. They are added on the takeoff side (see [AlmostTakeoff](help:tk-getting-started)).

## 6. Check the job
1. Click [Duct Fittings](cmd:duct.list). Type the **Job #**.
2. Check the sizes, connectors, seams, gauges and weights.
3. Select a row and click **Flat Patterns…** (or use [Flat Patterns (AlmostCAM)](cmd:duct.flats)) to see the real blanks.

## 7. Send it
Click [Send to AlmostCAM](cmd:duct.send), then pick one:
- **Preview Nest** to see the sheets.
- **Generate in AlmostCAM** to have AlmostCAM write the cut programs, DXF, labels and report.
- **Save Job File…** to keep a job file (.json).

## When AlmostCAM isn't running
| You do | What happens |
| --- | --- |
| Place or edit a standard fitting | Works. Sizes and weights come from AlmostCAD. |
| Place a new AlmostCAM Fitting | Stops with "AlmostCAM is not running..." until you start it. |
| Flat Patterns | Shows "AlmostCAM is not running on this PC." and a **Start AlmostCAM** button. |
| Preview Nest, Generate | "Start AlmostCAM first". |
| Save Job File | Works. |

The web version has no AlmostCAM. It shows the Duct Fittings list only.
