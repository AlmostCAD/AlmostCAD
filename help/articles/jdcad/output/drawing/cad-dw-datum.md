---
program: jdcad
area: DRAWING
kind: command
commands: [dw.datum]
keywords: [datum, datum identifier, datum feature symbol, datum triangle, gd&t]
related: [cad-guide-shop-symbols, cad-dw-fcf]
order: 166
---
# Datum Identifier

Datum Identifier places a datum feature symbol: the datum letter in a box on a filled triangle.

## How to use it
1. Click **Datum Identifier** in the SYMBOLS group.
2. Pick **Attach To**:
   - **Edge**: click the edge the datum stands on, then where the box goes. The triangle stands square on the edge.
   - **Dimension**: click the dimension of a feature of size. The symbol goes in line with the dimension line, at once, so type the letter first.
3. Type the **Letter**.
4. Click **OK**.

## Good to know
- Letters I, O and Q are not used.
- A letter names one datum feature: a second datum with a letter the sheet already has is placed, with a message that says so (give it another letter, or delete the other).
- Double-click the symbol to change its letter; drag it to move it.

## Where it is
{{ui:DRAWING › DRAWING › SYMBOLS}}

{{show:dw.datum}}
