---
program: jductcam
area: Estimate
kind: reference
commands: []
keywords: [estimate, price, cost, metal, labor, accessories, total, shop rates, placeholder rates, per item, quote, dollars, edit shop rates, est line]
related: [cam-standards-screen, cam-materials, cam-header-bar, cam-takeoff-screen]
order: 55
summary: The Estimate tab: a metal, labor and accessories price for the job, from your own shop rates.
---
# The Estimate screen

The Estimate tab puts a price on the job. It is in the SHOP DATA group of tabs. It is for quoting. It never changes the cut.

## What is on it

| Part | What it shows |
| --- | --- |
| JOB TOTALS | **METAL**, **ACCESSORIES**, **LABOR** and **TOTAL**, with a line under them for the weight, square feet and labor minutes. |
| PER ITEM | A table with one row per item: **#**, **FITTING**, **SIZE**, **QTY**, **MAT**, **SF**, **LB**, **$**, and a **TOTALS** row. |

## How the price is made

- **Metal**: the weight of the cut blanks times the price per pound for that material.
- **Labor**: labor minutes times the shop labor rate. The minutes are a set time per piece plus a set time per square foot.
- **Accessories**: a flat amount for each connector end. Accessories you set up per connector in the connector library add to this.

The weight and area come from the engine's own blanks, so they match the nest. Prices come from the **ESTIMATING — SHOP RATES** group in Shop Standards: price per pound for each material, shop labor rate, labor per piece, labor per square foot and accessories per connector end.

## The PLACEHOLDER RATES banner

A new install carries placeholder rates, flagged VERIFY. The banner reads: "PLACEHOLDER RATES. Every $ figure here comes from the SHOP RATES in Shop Standards, and they are still the shipped placeholders (marked VERIFY there) — set your own material, labor and accessory rates before you quote from these numbers."

Press **EDIT SHOP RATES** to go to those rows.

## Steps: price a job

1. Enter the job on the Takeoff tab.
2. Open the **Estimate** tab.
3. Read the JOB TOTALS and the PER ITEM table.
4. If the banner is up, set your own rates first. See [Shop Standards](help:cam-standards-screen).

## Good to know

- With no items the tab shows **NOTHING TO ESTIMATE**, with **GO TO TAKEOFF** and **LOAD SAMPLE JOB**.
- Fittings tagged **EST** in the fitting library are priced here even though they are not cut.
- An item the engine cannot build has no price yet. The totals leave it out.
- The foot of the tab says every $ figure is a display estimate from the editable SHOP RATES, never cut geometry.
