---
program: jdcad
area: SHOP
kind: command
commands: [shop.bend]
keywords: [press brake, bend order, back gauge setting, tonnage, collision, brake simulation, flange, hem, bend sequence, crash check]
related: [cad-guide-shop-bend-sequence, cad-shop-machines, cad-ref-shop-machines]
order: 170
---
# Bend Sequence

Bend Sequence bends a part on the press brake, step by step. It works out the order, the back gauge for each bend and the tons, and tells you what would hit the ram, the die or the fingers.

## How to use it
1. Pick a sheet metal piece or a duct fitting in the bottom bar. Make sure a press brake is on the floor.
2. Click **Bend Sequence**. The BEND SEQUENCE panel opens.
3. Read the **STEPS** and **CHECKS**. Click a step to jump to that bend.
4. Press **Play**. Each bend gauges, places, approaches, bends, returns and removes the part. **Step** goes to the next bend and **Reset** back to the first.

## The panel
- **Part**, its metal and its length. If the piece has more than one blank, a **Blank** row and a **Next Blank** button.
- **Machine** and **Tooling**: the punch and the V die. If you entered your dies in Shop Machines, they are used. If not, the die is estimated at 8 x thickness (10 x over 1/2"), and the panel says so.
- **Tons**: the tons needed against the brake's rating.
- **STEPS**: the bends in order, each with its back gauge setting.
- **CHECKS**: length, tons, flange, ram, die and fingers, each ok, warning or error.
- A BEND PROFILE shows the section at the die.

## Tips
- If the piece can not be bent, the panel says why. **Sample Part** bends a sample plenum side instead.
- The planner tries other orders when a bend would hit something, and keeps the one with the fewest hits. It gives the same answer each time for the same part.
- Enter your length, tonnage and V dies in [Shop Machines](cmd:shop.machines) for real checks.

## Where it is
{{ui:SHOP › FORM › BRAKE}}

{{show:shop.bend}}
