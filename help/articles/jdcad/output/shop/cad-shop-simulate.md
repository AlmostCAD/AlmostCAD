---
program: jdcad
area: SHOP
kind: command
commands: [shop.simulate]
keywords: [run machine, play machine, demo, animate, double-click machine, run simulation]
related: [cad-ref-shop-machines, cad-guide-shop-job-flow, cad-shop-flow]
order: 20
---
# Simulate

Simulate plays what the picked machine does. Each kind of machine has its own: a toolpath check, a bend sequence, a roll form, a weld and so on.

## How to use it
1. Click a machine on the floor to pick it. It lights up.
2. Click **Simulate**. You can also double-click the machine, or click the button in the MACHINE panel. Its name there matches the machine: Check Toolpath, Shear a Blank, Bend Sequence, Form an Edge, Roll a Round, Weld the Seams, Spot Weld a Seam or Pin a Panel.
3. The camera flies to the machine and a panel opens with the facts, the checks and the controls.
4. Press **Run** (or {{key:Space}}) to play. In the bend sequence the button is **Play**. **Step** goes to the next step. **Stop** (**Reset** in the bend sequence) goes back to the start.

With nothing picked you get "Pick a machine first".

## What it uses
The simulation uses the piece shown in the bottom bar ("Job flow"), when that piece goes through this kind of machine. If it does not, the machine plays a sample and says so. Sizes and speeds come from [Shop Machines](cmd:shop.machines).

## Closing it
Press {{key:Esc}} or close the panel. The machine puts its work away.

## Tips
- A hidden machine can not play. Show it first with its eye in the browser.
- If you move, turn or rebuild the machine while it plays, the simulation starts again at the same time.
- To play every machine the piece goes through, use [Play Job Flow](cmd:shop.flow).

## Where it is
{{ui:SHOP › FLOOR › MACHINES}}

{{show:shop.simulate}}
