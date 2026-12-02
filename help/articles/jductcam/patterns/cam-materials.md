---
program: jductcam
area: Patterns
kind: reference
commands: []
keywords: [materials, gauge table, thickness, weight, pounds per square foot, feed rate, galvanized, stainless, black iron, aluminum, one material per sheet]
related: [cam-material-gauge, cam-feeds, cam-shop-rules, cam-estimate-screen]
order: 95
summary: What the material and gauge choices decide: metal thickness, weight, feed rate and price.
---
# Materials, gauges and feed rates

The Material box on the Takeoff tab picks a **table** of gauges. Each gauge in the table has a thickness, a weight per square foot and, for most, a feed rate.

## The four materials

Galvanized, Stainless, Black Iron and Aluminum.

## What each table gives

| Value | Used for |
| --- | --- |
| Thickness | The metal thickness the engine uses for bends and sizes. |
| Pounds per square foot | The weight in the job bar. The weight is the blanks' area times this figure, with allowances. |
| Feed | The F word in the cut program. See [Feed rates](help:cam-feeds). |

The shipped numbers are neutral starting values, flagged VERIFY. Replace them with your own. See [Shop Standards](help:cam-standards-screen).

## Price

The Estimate tab prices metal by the pound for each material. Those prices are the ESTIMATING rates on Shop Standards. They never change the cut. See [The Estimate screen](help:cam-estimate-screen).

## Gauges you can pick

The gauge list on the Takeoff tab starts with **Auto (spec)**, then 26, 24, 22, 20, 18 and 16 ga. A material may not have every gauge in its table. The shipped aluminum table has no 26 ga. If a table lacks the gauge, the job stops with a message that names the gauge and the table.

## Tips

- The weight in the job bar is a metal weight of the cut blanks. It is not a shipping weight.
- A job with more than one gauge or material nests each one on its own sheets. A sheet is cut off one coil, so it holds one gauge and one material, and it runs at its own feed.
- Changing the material changes the weight, the feed and the price, and it can change the metal thickness.
