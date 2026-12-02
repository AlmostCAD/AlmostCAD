---
program: jdcad
area: DESIGN
kind: guide
commands: [parameters]
keywords: [variables, expressions, formulas, units, fractions, fractional inches, feet and inches, millimeters, user parameters, named dimension, fx, equations, document settings, decimal]
related: [cad-parameters, cad-sk-dim, cad-guide-solids, cad-prefs]
order: 5
---
# Parameters and expressions

Every size you type in AlmostCAD is a parameter. You can name your own, use math in any size box and change a size later without redrawing. This guide shows how.

## Type sizes
Any size box takes a number with a unit, a fraction or a formula.
| You type | You get |
| --- | --- |
| 24 | 24 in (the design uses inches) |
| 1 1/2 or 1-1/2 | One and a half inches |
| 2'-6 1/2" | Two feet, six and a half inches |
| 25 mm | 25 millimeters, shown in inches or millimeters as set |
| 90 deg | An angle |
| 3 * 4 + 1 | Math |

The units that work are in, inch, ", ft, ', mm, cm, m, yd, deg and rad. Math functions that work: sqrt, abs, round, floor, ceil, sin, cos, tan, asin, acos, atan, atan2, pow, min, max and hypot.

> Warning: Write the times sign. 2W is an error. Write 2 * W.

> Warning: Spaces matter around a minus sign. 24-1/2 is 24.5 (24 and a half). 24 - 1/2 is 23.5 (24 take away a half).

## Make your own parameter
1. Click [Change Parameters](cmd:parameters). The PARAMETERS window opens.
2. In the add row under **User Parameters**, type a **Name**.
3. Type the **Expression**, such as 36 in or 3/4.
4. Pick **Length**, **Angle** or **No units**, and click **Add**. If the name is no good, AlmostCAD says "Invalid parameter name". If it is taken, "That name already exists".

A name starts with a letter or an underscore, and has only letters, digits and underscores. It cannot be a unit, a function name or pi.

## Use a parameter
1. In any size box, type the name. For example, type W for a width. Or type a formula, like W / 2.
2. Dimensions driven by a parameter show **fx:** in front of the number.
3. When you change W in the PARAMETERS window, everything that uses it changes.

## Change a size later
1. Open [Change Parameters](cmd:parameters).
2. Find the size. The sizes of each feature are grouped under the feature, with user parameters on top.
3. Click the **Expression**, type the new value and press {{key:Enter}}.

You can also double-click a feature in the timeline and change it there, or double-click a dimension number in a sketch.

## Units and fractions
The design is in inches. How lengths show is a setting of the design.
1. In the browser, open **Document Settings** and click the **Units** row. The DOCUMENT SETTINGS - UNITS window opens.
2. Pick the **Length display**: **Fractional inches**, **Decimal inches**, **Architectural (ft-in)** or **Millimeters**.
3. Pick the **Fraction precision** (1/16, 1/32, 1/64 or 1/128) and the **Decimal places** (2, 3 or 4).
4. Click **OK**.

The defaults for new designs are in Preferences, on the **Units & Display** page.

## Up and down arrows
In a length box, the up and down arrows step by 1/16 in. Hold {{key:Shift}} to step by 1 in. In an angle box they step by 1 degree.

> Tip: A size drawn from a parameter is the best way to keep a family of parts in step, like a duct hanger with a width and a drop.
