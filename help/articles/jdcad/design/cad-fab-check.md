---
program: jdcad
area: DESIGN
kind: command
commands: [fab.check]
keywords: [design check, dfm, manufacturability, can we make it, check design, press brake check, hole too close, bend check, aisc bolt spacing]
related: [cad-fab-package, cad-bom, cad-prefs, cad-guide-fab-bom]
order: 86
---
# Fab Check

Fab Check checks the design against the shop and tells you what to fix before you cut or bend.

## How to use it
1. Click **Fab Check**. The FAB CHECK window opens.
2. Read the list in two columns: **Check** and **What to fix**. Each line is an **Error**, a **Warning** or a **Note**.
3. Fix the design, then click **Re-check**.
4. Use **Fab Package...** to make the job folder, or **Print / PDF...** to print the report. Click **Close** when you are done.

## What it checks
- Flange too short to bend, and hem too short.
- Hole too close to a bend, too close to the edge, too close to another hole, and too small to cut.
- Bend relief missing or too small, and bend radius too tight.
- Bolt too short, not enough thread, a Tek screw that cannot drill through, and a rivet grip that does not fit.
- AISC bolt hole distance to the edge, and bolt spacing.
- Parts that run into each other, and members longer than stock.
- Once you have entered your shop machines: press brake tonnage, shear capacity, too big for the plasma table, and bend longer than the brake.

## Shop machines
Enter your machines in {{ui:DESIGN › UTILITIES › PREFERENCES}} on the **Shop Machines** page. Until you do, the machine checks do not run, and the press brake die is estimated from the thickness: 8 times the thickness up to 1/2 inch, 10 times above. The **Shop Machines...** button in the window opens that page.

> Note: The limits in the checks are neutral published figures, and some are marked "verify". Check them against your own shop's rules before you trust them.

## Where it is
{{ui:DESIGN › SOLID › INSPECT}}

{{show:fab.check}}
