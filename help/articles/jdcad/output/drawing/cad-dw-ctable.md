---
program: jdcad
area: DRAWING
kind: command
commands: [dw.ctable]
keywords: [construction table, duct construction, leakage class, leakage table, pressure class, seal class, test pressure, static pressure class, smacna, duct construction and leakage, leak test, read spec, specification]
related: [cad-guide-shop-drawings-takeoff, cad-dw-readspec, cad-dw-legend, cad-dw-piecelist, cad-guide-duct-labels]
order: 260
---
# Construction Table

Puts the duct construction and leakage table on the sheet: each duct system's pressure class, seal class, leakage classes and test pressure, with your note under it.

## How to use it
1. Open the shop drawing in DRAWING.
2. Open the **TABLES** menu and click **Construction Table**. The CONSTRUCTION TABLE box opens with a row for each duct system the takeoff has.
3. Fill in each row from the job's specification. [Read Spec](cmd:dw.readSpec) can do that for you: it reads the spec and fills the rows with what you accept.
4. Type the specification's test note in **Note** if it has one.
5. Click **Place**, then click on the sheet where the table's top-left corner goes.

To change it later, double-click the table. If the sheet already has one, **Construction Table** opens it.

## The rows
| Column | What goes in it |
| --- | --- |
| Duct system | The system's name, such as SUPPLY UPSTREAM OF VAV BOXES or RETURN DUCTWORK. |
| Pressure class | The static pressure class, such as 2" W.C. or -1" W.C. Pick from the list or type it. |
| Seal class | A, B or C, or - for none. |
| Leakage: rect., Round, Flat oval | The leakage class for each duct shape, as the specification gives it. |
| Test pressure | The pressure the duct is tested at, when the specification calls for a test. |

**Add a System** adds a row. The trash button deletes one. **Seal Classes from SMACNA** fills each row's seal class from its pressure class: A for 4" W.C. and up, B for 3", C for 2", and C for 1/2" and 1" duct upstream of VAV boxes.

## Where the first rows come from
- One row for each system in the takeoff: outside air, supply, return, exhaust and transfer. A system you named yourself in the takeoff gets its own row.
- Supply with VAV boxes gets two rows: upstream of the boxes and downstream.
- The pressure classes start as SMACNA's for a design that names none: 2" W.C. between the supply fan and the VAV boxes, and 1" W.C. for all other duct. Return, exhaust and outside air start negative.
- Leakage classes and test pressures start empty. They come only from the specification.
- When you have read the job's spec with [Read Spec](cmd:dw.readSpec), the rows start with what you accepted from it, and the note under the table with its leakage test. What the spec did not give starts as above.

## Good to know
- The table prints in the PDF and goes on the TABLES layer of the sheet DXF.
- Drag it to move it. Click it and press Delete to take it off.
- Each change is one step in Undo.

## Where it is
{{ui:DRAWING › DRAWING › TABLES}}, in the menu.

{{show:dw.ctable}}
