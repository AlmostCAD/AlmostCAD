---
program: jdcad
area: DESIGN
kind: command
commands: [config.insert]
keywords: [insert design, insert configured design, insert into current design, subassembly, configured part, instance configuration, part number in bill of materials]
related: [cad-guide-configurations, cad-config-configure, cad-config-export]
order: 41
---
# Insert Design…

Insert Design puts another saved design into this one as a component of its own. When that design has configurations, you pick which one, and each copy you insert can show a different one.

## How to use it
1. Click **Insert Design…** ({{ui:DESIGN › SOLID › INSERT}} menu, or {{ui:DESIGN › UTILITIES › CONFIGURE}}).
2. Pick the design file (.ac3d, or an older .jdcad).
3. When it has configurations, the **INSERT DESIGN** window asks for the **Configuration**. Its Default is picked first and marked "(Default)". The part number and description of the one picked show under it.
4. Click **OK**.

The design goes in as one step on the timeline with its own component, named after the design. It goes into the active component.

## What comes in
- Every step of its timeline, also the suppressed ones, so another configuration can turn them on.
- Its own parameters. They are never shared with this design's: a name this design already has gets _2, _3 ...
- Its files, sheet metal rules, appearances, materials and names.

## Changing an instance's configuration
- Right-click the component in the browser: the menu lists **Configuration: <name>** for each of its configurations, with a check on the one it shows. Click another to switch it. Its rules are checked first.
- In this design's own table, a **Component Configurations…** column picks it per row.

## In the bill of materials
Each inserted design is one row in **CONFIGURED PARTS**: the configuration's description (else the design's and the configuration's names), and its part number as **P/N ...**. Copies showing the same configuration are counted together.

## Tips
- Undo takes the whole insert back in one step.
- A design with no configurations goes in as it is.

## Where it is
{{ui:DESIGN › SOLID › INSERT}}

{{show:config.insert}}
