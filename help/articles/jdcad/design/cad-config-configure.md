---
program: jdcad
area: DESIGN
kind: command
commands: [config.configure]
keywords: [configurations, configuration table, configure, variants, sizes, family of parts, part numbers, rules, active configuration, default configuration, switch size, text parameter]
related: [cad-guide-configurations, cad-config-insert, cad-config-export, cad-parameters]
order: 40
---
# Configure

Configure turns one design into many sizes. It opens the **CONFIGURATIONS** window: a table whose rows are configurations (24x12, 30x14 16ga) and whose columns are what changes from one to the next. The design always shows the active configuration; the timeline is shared by all of them.

## How to use it
1. Click **Configure** ({{ui:DESIGN › UTILITIES › CONFIGURE}}). The first time, the table starts with one row, **Default**, holding the design as it is.
2. Click **Add Column** and pick what changes: **Parameters…**, **Feature Suppression…**, **Visibility…**, **Appearance…**, **Physical Material…**, **Sheet Metal Rule**, **Joint Values…** or **Component Configurations…**. Tick the ones you want and click **OK**. Every row starts with the value the design has now.
3. Click **Add Configuration** for each size. A new row is a copy of the Default.
4. Type each row's name, part number, description and values in the grid. Press {{key:Enter}} to keep a value; {{key:Esc}} puts it back.
5. Click the round button at the start of a row to make it the active one. The model rebuilds at that size.
6. Click **Close**. The window can stay open while you work on the model.

## The table
| Column | What it holds |
| --- | --- |
| (round button) | The active configuration. Click another to switch. |
| Name | The configuration's name. Names are unique. The Default row shows a **Default** tag. |
| Part Number | Its part number for the bill of materials and drawings. {W} in it is the value of parameter W. |
| Description | Its description. {Name} works here too. |
| Parameter | The expression: 30 in, W / 2, or words for a text parameter. |
| Feature Suppression | A check box: ticked, the step is computed; clear, it is suppressed in that configuration. |
| Visibility | A check box: the body or component is shown or hidden. |
| Appearance, Physical Material | The finish or material that body (or component) has, or None. |
| Sheet Metal Rule | The rule every sheet metal step of the design uses. |
| Joint Values | Where a joint is driven to, or its snap offset or angle. |
| Component Configuration | The configuration an inserted design shows (see [Insert Design…](cmd:config.insert)). |

Each column heading says what it is (User Parameter, Model Parameter, Text Parameter, Joint ...) and has an **X** that removes the column. The design keeps its value now.

## The buttons
| Button | What it does |
| --- | --- |
| Add Configuration | A new row, a copy of the Default. |
| Add Column | What changes from one configuration to the next. |
| Copy Table | Copies the table, tab separated, to paste into a spreadsheet. |
| Paste Rows | Rows from a spreadsheet or a CSV, with the heading line (Name, Part Number, Description, then the column headings). A row whose name is in the table is changed; a new name is added. When the clipboard cannot be read, a box opens to paste into. |
| Rules | The rules each configuration must keep (see below). |
| Check Rules | Runs the rules on every configuration and lists the ones that fail. Values the rules set are filled in. |
| More | **Export CSV…**, **Import CSV…**, **Export Configurations…**, **Insert Design…** and **Remove Configurations**. |

Each row's **...** button has **Activate**, **Set as Default**, **Duplicate**, **Move Up**, **Move Down** and **Delete**; the trash button beside it deletes the row too. The Default and the active configuration cannot be deleted (the trash button is off on them and says why).

## Rules
Click **Rules** and type one rule a line:
- `W in 24..36` - the width must stay between 24 in and 36 in. A plain number in a range reads in the parameter's units.
- `H <= W`, `Finish == 'Galv'`, `W >= 12 and H < 30` - tests that must hold (and, or; == != < <= > >=).
- `if W > 24 then T = 3/4 in` - sets values in a configuration when the test holds. Put ; or , between several.

**Check** shows what fails before you keep them. When you switch to a configuration that breaks a rule, it is not switched to and the message says which rule, which configuration and why, for example "Rule 1 (W in 24..34) fails on 36x18: W is 36", not in 24"..34"".

## Changing a value outside the table
When the active configuration drives a value and you change it somewhere else (Change Parameters, a step suppressed on the timeline, a body hidden), AlmostCAD asks: **This Configuration Only** or **All Configurations**. The change is part of the same undo step.

## Switching
- In the browser, under the design's row, the **Configuration** row has a list of the configurations. Pick one to switch.
- Every switch is one undo step: {{key:Ctrl+Z}} goes back to the configuration before.

## Tips
- A text parameter (Change Parameters, kind **Text**) holds words: 'Galv', or pieces joined with +, like 'PL-' + W + 'x' + H. Use it in a part number as {PN}.
- **Remove Configurations** takes the table away; the design keeps the values of the active configuration. Undo brings the table back.
- A design saved before configurations opens with none and works as it did.

## Where it is
{{ui:DESIGN › UTILITIES › CONFIGURE}}

{{show:config.configure}}
