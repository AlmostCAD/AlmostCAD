---
program: jdcad
area: DESIGN
kind: reference
commands: [part.library, part.insert]
keywords: [structural bolt, heavy hex bolt, a325, a490, f3125, heavy hex nut, a563, a194, 2h, dh, f436, hardened washer, beveled washer, bevel washer, tapered flange, channel flange, beam flange, skid, steel connection, hand-modeled nut, modeled by hand, nut gap, nut off the steel]
related: [cad-part-insert, cad-part-library, cad-bom, cad-guide-inspect]
order: 96
---
# Structural bolts

The Fasteners folder of the [Parts Library](cmd:part.library) has the bolting for steel connections: heavy hex structural bolts, heavy hex nuts and hardened washers, at the sizes the published standards print, 1/2 in to 1-1/2 in.

## What is in the library
| Family | Standard | Sizes | Material |
| --- | --- | --- | --- |
| Heavy Hex Structural Bolt | ASME B18.2.6 | 1/2-13 to 1-1/2-6, in the lengths a Hex Cap Screw of the size comes in (1-1/8 in and up: the 1 in lengths) | A325 plain (the default), A490 plain, A325 hot-dip galvanized (ASTM F3125) |
| Heavy Hex Nut | ASME B18.2.2 | 1/2-13 to 1-1/2-6 | A563 DH plain (the default), A194 2H plain, A563 DH hot-dip galvanized |
| Hardened Washer | ASTM F436 | 1/2 to 1-1/2 | F436 plain (the default), F436 hot-dip galvanized |
| Beveled Washer | ASTM F436 beveled | 1/2 to 1-1/2: 1-3/4 in square to 1 in, 2-1/4 in above; 5/16 in thick in the middle, 1:6 slope | F436 plain, F436 hot-dip galvanized |

A heavy hex head and nut are bigger than a cap screw's: a 5/8 one is 1-1/16 across the flats, the head 25/64 high and the nut 39/64 thick.

## Put a bolt through a connection
1. Open [Insert Part](cmd:part.insert) and pick **Heavy Hex Structural Bolt**, or type it for AI control, like "5/8-11 x 2 A325 structural bolt".
2. Click the hole edge. Turn **Fit to Hole** on to take the size from the hole and the length from the steel it goes through.
3. Under **FASTENER STACK**, set **Under Head** to Hardened Washer (F436), **Nut** to Heavy Hex Nut and **Under Nut** to Hardened Washer (F436). The nut and washers come in the bolt's grade: a galvanized bolt gets a galvanized nut and washers.
4. Click **OK**.

The nut side seats under what the bolt goes through: through a beam's top flange, the nut sits under that flange, not under the beam. If a web or its fillet comes inside the nut's room, the dialog says so: move the hole farther from it.

A nut or washer you modeled yourself on the hole, as a plain body (small, centered on the bolt, with a hole the bolt passes through), is not counted as steel: the library nut seats against the steel where yours sits, and **Fit to Hole** sizes the bolt for the steel only. The dialog says "a nut or washer modeled by hand is on this ... hole". Delete yours so the two do not overlap.

## Tapered flanges
The inside of a C channel's or an S beam's flange slopes 1:6. A flat washer and nut there go down to the flange's thickest point under them, so nothing runs into the flange, and the dialog says the flange slopes. Set **Under Nut** to **Beveled Washer (F436)**: its sloped face lies on the flange, thick side toward the flange's toe, and the nut sits square under it. On a flat face the dialog says a beveled washer is the wrong one.

## In the lists
- A drawing's parts list writes them the way a structural list does: "5/8-11 x 2 HEAVY HEX STRUCTURAL BOLT, F3125 A325", "5/8-11 HEAVY HEX NUT, A563 DH", "5/8 HARDENED WASHER, F436".
- The [Bill of Materials](cmd:bom) counts them under HARDWARE.
- An A490 bolt is never hot-dip galvanized: asking for one is refused, with what to use instead.

## Good to know
- The clearance holes for 1-1/8 in and bigger are not in the tables, so the part's card leaves them out and says to check them.
- **Offset** lifts the bolt head and its washer off the face; the nut stays on the far face.

## Where it is
{{ui:DESIGN › SOLID › INSERT}}
