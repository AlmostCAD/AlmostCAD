---
program: jdcad
area: DESIGN
kind: command
commands: [combine]
keywords: [boolean, join bodies, merge, subtract, cut body, intersect, union, weld]
related: [cad-extrude, cad-shell, cad-guide-components]
order: 44
---
# Combine

Combine joins two bodies into one, cuts one out of another, or keeps only where they overlap.

## How to use it
1. Click **Combine**.
2. Click the body to keep in the **Target Body** box.
3. Click the other bodies in the **Tool Bodies** box.
4. Pick the **Operation**: **Join**, **Cut** or **Intersect**.
5. Turn on **New Body** to get the result as a new body. Turn on **Keep Tools** to keep the tool bodies.
6. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Join | Fuses the bodies into one. |
| Cut | Takes the tool bodies out of the target. |
| Intersect | Keeps only the part where they overlap. |
| New Body | The result is a new body, and the target stays. |
| Keep Tools | The tool bodies stay after the cut. |

## Tips
- To cut a hole with a body, model the shape of the hole as a body, then Combine with **Cut**.
- **New Body** and **Keep Tools** both start off. With them off, the tool bodies are used up and the target body changes.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}}

{{show:combine}}
