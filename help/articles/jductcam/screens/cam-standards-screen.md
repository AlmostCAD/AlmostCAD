---
program: jductcam
area: Shop Standards
kind: guide
commands: []
keywords: [shop standards, unlock editing, save and lock, measured, verify, info, company info, edit allowances, change numbers, locked, setup guide, first run, neutral defaults, undo, unsaved changes]
related: [cam-shop-rules, cam-materials, cam-specs, cam-old-numbers, cam-header-bar]
order: 60
summary: Unlock the Shop Standards tab, change a number safely, save it, and use the first-run guide.
---
# Shop Standards

The Shop Standards tab holds every number AlmostCAM cuts with: the allowances, notches, nesting rules, feed rates and rates of your shop. The page opens locked, so a stray click cannot change them.

The line under the title reads: "Every value below drives the plasma table. MEASURED = confirmed by your shop on cut parts. VERIFY = carried over, not yet confirmed — check before relying on it."

| Flag | Meaning |
| --- | --- |
| MEASURED | Confirmed by your shop on cut parts. |
| VERIFY | Not yet confirmed. Check it before you rely on it. |
| INFO | Text or information, such as the company boxes. |

## The shipped numbers are neutral

A new install carries neutral starting values, and they are all VERIFY. The job bar shows **NEUTRAL DEFAULTS — VERIFY BEFORE CUTTING** until your own MEASURED values are saved. Do not cut metal on them. See [Reading the job bar](help:cam-header-bar).

## Steps: change a number

1. Open the **Shop Standards** tab. The button at the top right is **UNLOCK EDITING**.
2. Press it. A window asks **UNLOCK SHOP STANDARDS?**. It says these numbers drive the plasma table, and that MEASURED values should change only from a first-article measurement.
3. Press **UNLOCK EDITING** to go on, or **CANCEL**.
4. Click a value and type the new number. Fractions are fine. A count such as "3 UNSAVED CHANGES" shows at the top.
5. Press **SAVE & LOCK**. The values are written and the page locks again.
6. A line tells you what changed, such as "Saved 2 changes: …". Press **UNDO** to put the file back as it was before.
7. Check the flat patterns and the cut programs. They rebuild with the new numbers.

## When a save is refused

- **Not saved — N values need fixing first: …. Nothing was written.** A number box is blank, not a number, below zero, or far too large. The message names each box. Fix them and save again.
- **Not saved — …** followed by a reason: the engine refused the values.
- **Not saved — the engine could not be reached.** Your values stay on the page. Try SAVE & LOCK again.

## Leaving with unsaved changes

If you leave the tab while you have unsaved changes, a window asks **STAY HERE**, **DISCARD CHANGES** or **SAVE & LOCK**.

## The first-run guide

The **SETUP GUIDE** button opens **FIRST RUN — SET UP YOUR SHOP**. It opens by itself on neutral standards. It has three steps: **COMPANY & MACHINE**, **COIL & FEEDS** and **FIRST ARTICLES**. Tick each as you go. **PRINT CHECKLIST…** opens the **FIRST-CUT CHECKLIST** window, which you can copy or print.

## More than numbers

Below the number groups are the **SPECIFICATIONS** card, the **CONNECTOR & SEAM LIBRARY** with the accessories for each connector end and the **CORNER NOTCH DESIGNER**. See [Specs and Auto](help:cam-specs).

## Good to know

- The numbers are saved to the shop's standards file on this PC. Every job uses them from then on.
- Closing the program while editing does not save. Press SAVE & LOCK first.
- The Estimate tab's prices come from the ESTIMATING group. They are for estimates only. See [The Estimate screen](help:cam-estimate-screen).

## The sections

See [What the shop rules control](help:cam-shop-rules) for every group and row.

> Warning: Do not change a MEASURED number to make one job fit. Change it only after you have cut a piece and measured it. A VERIFY number is a good one to change after a first article.
