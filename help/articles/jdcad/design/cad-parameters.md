---
program: jdcad
area: DESIGN
kind: command
commands: [parameters]
keywords: [variables, named values, formula, equation, user parameter, fx, expressions, driven dimensions]
related: [cad-guide-parameters, cad-sk-dim, cad-extrude]
order: 49
---
# Change Parameters

Change Parameters opens a table of every size in the design, so you can change one and watch the model follow.

## How to use it
1. Click **Change Parameters**. The PARAMETERS window opens.
2. To change a size, click its **Expression**, type a new value and press {{key:Enter}}.
3. To add your own named value, use the add row under **User Parameters**: type a **Name**, an **Expression**, pick **Length**, **Angle** or **No units**, and click **Add**.
4. Click **Done**.

## The window
| Column | What it shows |
| --- | --- |
| Name | The parameter name. |
| Expression | What you typed, like 24 or W / 2. |
| Value | The result. |
| Comment | A note for yourself. |

A user parameter also has a trash button. You cannot delete one that another parameter uses.

User Parameters are on top. Below them are the sizes from each feature, grouped by feature.

## Tips
- A name starts with a letter or an underscore, and has only letters, digits and underscores.
- Expressions take fractions (1 1/2), feet and inches (2'-6 1/2"), and math like W / 2. See [the parameters guide](help:cad-guide-parameters).
- Any size box in a dialog takes a parameter name, so one number can drive many features.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}} (open the menu under the group name)

{{show:parameters}}
