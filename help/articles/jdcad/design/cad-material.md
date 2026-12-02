---
program: jdcad
area: DESIGN
kind: command
commands: [material]
keywords: [physical material, steel, aluminum, weight, density, 6061, A36, stainless, plastic, bom material]
related: [cad-appearance, cad-bom, cad-guide-appearance-material]
order: 47
---
# Physical Material

Physical Material tells AlmostCAD what the picked bodies are made of. It sets their color, their weight, and the MATERIAL in the bill of materials and the build sheets.

## How to use it
1. Click **Physical Material** (open the menu under **MODIFY**).
2. Click the bodies in the **Bodies** box. Pick as many as you like.
3. Pick the **Material** from the list.
4. Click **OK**.

If the bodies you picked have different materials, the list starts on "Keep each body's own (they differ)", and OK changes nothing until you pick another row. The "None (default look)" row takes the material off.

## The material list
| Group | Materials |
| --- | --- |
| Aluminum | Aluminum 6061-T6, Aluminum 6061-T6 hard anodized, Aluminum 5052-H32, Aluminum 3003-H14 |
| Steel | Steel (plain), Steel 1018 cold rolled, Steel A36, Steel 4130, Steel 4140, Steel 4140 hardened, Steel 1045 hard chrome, Spring steel 1075 hardened, Galvanized steel, Steel zinc plated, Steel black oxide, Music wire (springs) |
| Stainless | Stainless 304, Stainless 316 |
| Copper alloys | Bronze 932 (bearing bronze), Bronze 673 (manganese bronze), Brass 360 |
| Plastics and rubber | Acetal (Delrin), Bearing plastic (iglide), Nylon 6/6, UHMW polyethylene, Urethane 90A, Rubber black, Vinyl grip red |

## Tips
- The list is fixed. If your material is not in it, pick the closest one.
- This is the material, not just the look. For paint and finish only, use [Appearance](cmd:appearance).
- The weight shows in a body's **Properties** (right-click the body) and in [Bill of Materials](cmd:bom).
- One undo undoes the whole change.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}} (open the menu under the group name)

{{show:material}}
