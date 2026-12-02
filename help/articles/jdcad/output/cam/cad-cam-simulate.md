---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.simulate]
keywords: [simulation, stock removal, verify, collisions, backplot, cycle time]
related: [cad-guide-cam-milling, cad-guide-cam-turning]
order: 23
---
# Simulate

Simulate plays the setup's program (or the picked operation) on the stock with the tool and its holder: the stock is cut away as the tool goes, collisions are listed, the cycle time is told, and when it reaches the end the stock left is measured against the model.

## How to use it
1. Click {{ui:MANUFACTURE > MILLING > ACTIONS > Simulate}}. What is not generated yet is generated first.
2. In the **SIMULATE** panel, click **Run** ({{key:Space}}). **Step** ({{key:→}}) goes to the next operation, **Stop** back to the start; 1x, 4x, 16x and 64x set the speed.
3. **SHOW** turns the cut stock, the tool and the toolpath on or off.
4. Close the panel to go back to the setup.

## What it checks
- A cut into the model: the tool's shape, less 0.002" all round, going into the part anywhere along a move (a contour whose compensation is in the control is played where the control puts the tool, its radius to the side). A chamfer may go its leg past the model's square edge, a thread mill its thread's depth past the hole, a spot drill its mark wider than the hole, and an engraving (Trace) is the cut asked for: those are not counted. A tap cuts its tap drill's diameter (the hole it is fed into), so tapped holes are not cuts into the model. Each operation that cuts in says once how far it goes in, where it goes in deepest.
- The holder (and the shank above the flutes) running into the stock, the tool or the holder running into a fixture (on a lathe, the chuck), a rapid move into the stock, a move past the machine's travel. Click a finding to go to its moment.
- **STOCK LEFT**: the stock against the model plus the stock to leave, at every cell of the stock (a mill: a point in every cell of the stock grid, from 0.004" to 0.03" by the size of the stock; a lathe: every 0.002" along the part): the share within ±0.002", the share away from the walls (leaving out the inside corners a round tool cannot reach: the largest end mill's radius, a lathe's nose radius), the most left over and the most gouged (a lathe: the most cut under), in inch decimals. Most gouged is the same measure as the cuts into the model above: the list never says "No collisions" while the stock is gouged.
- On a lathe the chuck's jaws hold the bar's back: as much of the bar behind the part (the setup's Back Offset) as the jaws are long.

The mill's stock is a height map seen down the tool axis: exact for a 3-axis tool, which cannot undercut.
