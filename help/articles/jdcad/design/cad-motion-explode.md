---
program: jdcad
area: DESIGN
kind: command
commands: [motion.explode]
keywords: [exploded view, pull apart, assembly instructions, expand, blow up, disassemble, assembly view]
related: [cad-motion-build, cad-motion-sliders, cad-guide-motion]
order: 152
---
# Explode

Explode pulls the design apart to show how it goes together. The model itself does not change.

## How to use it
1. Click **Explode**.
2. Pick the **Type**: **Automatic**, **Move** or **Put Back**.
3. Set the options (below), then click **OK**.
4. The first exploded view you make opens the Sliders panel. Slide it apart and back together there.

## The types
| Type | What it does |
| --- | --- |
| Automatic | Every body (or the ones you pick) comes away from the biggest piece, which stays put. Screws, washers and nuts come out of their holes along their axis. |
| Move | The bodies you pick move by the **X Distance**, **Y Distance** and **Z Distance** you type, or you drag the arrows. |
| Put Back | The bodies you pick (or all) go back where they belong. |

## Options
| Option | What it does |
| --- | --- |
| Bodies | The bodies to explode, move or put back. Leave empty for all on Automatic and Put Back. |
| Stays Put | The body that does not move. It starts as the biggest piece. |
| Spacing | How far apart the pieces go. It must be more than zero. |
| Frame Members | **One Piece** keeps frame members together. **Separate** pulls them apart one by one. |
| Trail Lines | Draws a line from each piece back to where it belongs. |

## Tips
- While the dialog is open the view shows fully apart.
- Once an exploded view exists, the dialog opens on **Move**, so a drag does not redo it all.
- The exploded view is what [Build Steps](cmd:motion.build) uses to make steps.
- It is one Undo step.

## Where it is
{{ui:DESIGN › SOLID › MOTION}}

{{show:motion.explode}}
