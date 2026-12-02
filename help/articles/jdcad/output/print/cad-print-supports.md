---
program: jdcad
area: PRINT
kind: command
commands: [print.supports]
keywords: [support, tree support, overhang, build plate only, bar supports]
related: [cad-guide-printing, cad-print-slice, cad-print-settings]
order: 40
---
# Supports

Supports holds up faces that lean past the overhang angle from upright and face down. While the dialog is open, those faces light red on the parts.

## How to use it
1. Click **Supports**.
2. Turn **Supports** on, pick the type and angle, and click **OK**.

## Options
- **Supports**: on or off.
- **Type**: **Tree** (branches that lean toward each other, join, grow thicker and step round the part; the first choice) or **Bar** (straight columns of lines).
- **Overhang Angle**: from upright; the first value is 50 deg.
- **Build Plate Only**: supports only stand on the bed; one that would stand on the part is left out, and the checks count them.
- **Density (%)**: how close the bar supports' lines are (15). Tree supports do not use it.
- **Z Gap (layers)**: the gap under the part (1).

## When it refuses
- An angle outside 10 to 89 degrees, a density outside 5 to 100 or a Z Gap outside 0 to 5 is refused.

## Where it is
{{ui:PRINT › SETUP › SUPPORTS}}

{{show:print.supports}}
