---
program: jdcad
area: DESIGN
kind: command
commands: [sm.rules]
keywords: [gauge, k factor, k-factor, bend allowance, bend radius, relief, material thickness, shop library, bend deduction, hem deduction, hem chart]
related: [cad-guide-sheet-metal-basics, cad-sm-flange, cad-sm-flat]
order: 100
---
# Sheet Metal Rules

Sheet Metal Rules is where you pick the gauge and set how AlmostCAD bends it: thickness, K factor, bend radius, reliefs, gaps and the hem deduction.

## How to use it
1. Click **Sheet Metal Rules**. The **SHEET METAL RULES** window opens. It also opens from the **SETUP** group of the FLAT PATTERN tab.
2. The left side lists **IN THIS DESIGN** and the **LIBRARY** (grouped by material, plus **Shop rules** you saved).
3. Click a library rule, such as Galvanized steel 20 ga, then click **Copy to Design**.
4. Click **Set Active** (or double-click the rule) so new sheet metal uses it. The round dot marks the active rule.
5. Edit the fields on the right and click OK.

## The fields
| Field | What it is |
| --- | --- |
| Material | A name for the metal. |
| Thickness | The metal thickness. |
| K Factor | Where the neutral line sits in the bend, between 0 and 1. |
| Bend Radius | The inside bend radius. |
| Bend Relief Shape | **Round**, **Rectangular**, **Tear** or **None**. |
| Relief Width | Width of the relief cut at a bend. |
| Relief Depth (past bend) | How far the relief cuts past the bend. |
| Corner Relief | **Round**, **Square** or **None**. |
| Corner Relief Size | Size of the corner relief. |
| Miter Gap | Gap at a mitered corner. |
| Closed Hem Gap | Gap left in a flat hem. |
| Hem Deduction | Leave it blank (the grey value reads "bend math") and hems unfold by the K factor like any bend. Type a number and flat and double hems take their flat length from it instead (below). |

Each field takes an expression. You can use `thickness`, `bendRadius` and your parameters, for example "max(thickness, 0.06 in)". The grey value beside the field shows the answer.

## Buttons
- **New** makes a copy of the selected rule. **Delete** removes it from this design (features using it fall back to the active rule).
- **Save to Shop Library** keeps the rule on this PC so every design can use it. **Remove from Shop Library** takes it back out.

## Tips
- The library's K factors and gaps are neutral starting values, and the window says "confirm it with a test bend on your brake and save the measured rule to your shop library." Do that once per gauge.
- The bend allowance AlmostCAD uses is the bend angle (in radians) times the inside radius plus K times thickness.
- OK refuses a rule with an error, for example a K factor outside 0 to 1.
- **Hem Deduction** is how much less blank a hem takes than its Length, the number on your shop's hem chart. With the default Tangent bend position, a flat hem adds its Length less the deduction, and a double hem adds twice that. A deduction of 0 adds the whole Length. The other hem types keep the bend math. For example, 16 ga with a Hem Deduction of 0.031: a 1/2 in flat hem adds 0.469 in, a 1 in flat hem adds 0.969 in and a 1/2 in double hem adds 0.938 in.
- A Hem Deduction can't be negative and must be less than twice the thickness.

## Where it is
{{ui:DESIGN › SHEET METAL › MODIFY}}

{{show:sm.rules}}
