---
program: jdcad
area: DESIGN
kind: guide
commands: [config.configure, config.insert, config.export, parameters]
keywords: [configurations, one design many sizes, family of parts, variants, sizes, part numbers, rules, text parameters, insert design, export all sizes]
related: [cad-config-configure, cad-config-insert, cad-config-export, cad-parameters]
order: 8
---
# Configurations: one design, many sizes

A shop makes the same part in many sizes: a plate at 24x12 and 30x14, a fitting in 16 and 20 gauge. Configurations keep them all in one design. You model it once; a table says what each size changes, and you switch from one to the next.

## Make the table
1. Put the sizes you will change in parameters (W, H, T): [Change Parameters](cmd:parameters).
2. Click [Configure](cmd:config.configure). The table starts with one row, **Default**: the design as it is.
3. **Add Column › Parameters…**: tick W and H.
4. **Add Configuration** for each size; type its name and values.
5. Leave a step out of one size with **Add Column › Feature Suppression…** and clear its box in that row.

## What a column can change
| You want | Add Column |
| --- | --- |
| Other sizes | **Parameters…** (user or model, number or text) |
| A hole, a flange or a stiffener in some sizes only | **Feature Suppression…** |
| A part shown in one size and not another | **Visibility…** |
| Another finish or metal | **Appearance…**, **Physical Material…** |
| Another gauge for sheet metal | **Sheet Metal Rule** |
| A mechanism in another place | **Joint Values…** |
| An inserted design at another size | **Component Configurations…** |

## Switch sizes
- The browser's **Configuration** row lists them: pick one. The model rebuilds and the timeline is the same.
- Each switch is one undo step.
- A size the model cannot be built at (a width of 0, a hole off the part) is still switched to, and a message names the steps that fail and why: change the values, or switch back.
- Change a driven value outside the table and AlmostCAD asks: **This Configuration Only** or **All Configurations**.

## Part numbers and descriptions
- Each row has a **Part Number** and a **Description**. {W} in them is the value of parameter W.
- A text parameter holds words. In [Change Parameters](cmd:parameters), add one with the kind **Text**: 'Galv', or pieces joined with +, like 'PL-' + W + 'x' + H. A part number of {PN} then reads PL-30x14 in the 30x14 row.
- A number expression cannot use a text parameter; it says so.

## Keep sizes inside what the shop makes
**Rules** in the table hold a test a line: `W in 24..36`, `H <= W`, `if W > 24 then T = 3/4 in`. A size that breaks a rule is not switched to, and the message names the configuration and why. **Check Rules** runs them on every row.

## Work with a spreadsheet
**Copy Table** puts the table on the clipboard for a spreadsheet; **Paste Rows** brings rows back (matched by Name; new names are added). **More › Export CSV…** and **Import CSV…** do the same with a file.

## Use the sizes elsewhere
- [Insert Design…](cmd:config.insert) puts a saved configured design into another one at the configuration you pick. Right-click its component to switch it. The bill of materials lists each one with its part number.
- [Export Configurations…](cmd:config.export) writes every size to STEP, STL or flat pattern DXF in one go, named after the design and the configuration.
- The table's rows, headings and the active one are kept for drawings to show as a configuration table.

{{show:config.configure}}
