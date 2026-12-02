---
program: jdcad
area: DRAWING
kind: command
commands: [dv.break]
keywords: [break view, broken view, long part, break lines, jagged, shorten a view]
related: [cad-guide-shop-symbols, cad-dv-aux, cad-dv-cropview]
order: 161
---
# Break View

Break View takes a stretch out of a long part's view and closes the two sides up, with break lines at the gap. A dimension across the break still measures the part as it is.

## How to use it
1. Open the **CREATE** menu and click **Break View**.
2. Click the view (or pick it first).
3. In the dialog pick the **Orientation**: **Horizontal** takes out a stretch along the part's length across the paper, **Vertical** one up and down.
4. Click where the stretch starts, then where it ends. It is shaded orange.
5. Click more pairs to take out more stretches.
6. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Orientation | **Horizontal** or **Vertical**. |
| Break Gap | The room left between the two sides on the paper. Starts at 1/4 in. |
| Break Line | **Jagged**, **Straight** or **Curved** lines at each side of the gap. |

## Good to know
- Dimensions, notes and symbols on the view stay on what they point at; their lines are drawn shorter, their numbers do not change.
- **Edit** on the view lists its breaks: untick **Keep** to take them all away, or change the **Break Line** and **Break Gap**.

## Where it is
{{ui:DRAWING › DRAWING › CREATE}}, in the menu

{{show:dv.break}}
