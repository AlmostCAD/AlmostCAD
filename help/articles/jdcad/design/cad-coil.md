---
program: jdcad
area: DESIGN
kind: command
commands: [coil]
keywords: [spring, helix, thread, acme screw, lead screw, helical, spiral, threaded rod]
related: [cad-sweep, cad-revolve]
order: 30
---
# Coil

Coil sweeps a small cross-section around an axis along a helix. Use it for a spring, an Acme screw thread or a helical slot.

## How to use it
1. Click **Coil** (open the menu under **CREATE**).
2. Pick the **Axis**. It starts as the Z axis.
3. Pick the **Type**, then set the sizes it asks for.
4. Pick the **Section** and its **Section Size**.
5. Pick the **Operation** and click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Type | **Revolution and Height**, **Revolution and Pitch**, or **Height and Pitch**. |
| Diameter | The coil diameter. Starts at 2 in. |
| Revolutions | Number of turns. Starts at 4. |
| Height | Total height. Starts at 2 in. |
| Pitch | Distance from one turn to the next. Starts at 1/2 in. |
| Taper Angle | Makes the coil cone-shaped. |
| Rotation | **Right Hand** or **Left Hand**. |
| Section | **Circular**, **Square**, **Triangular (External)**, **Triangular (Internal)**, **Acme (External)** or **Acme (Internal)**. |
| Section Position | **Inside**, **On Center** or **Outside** of the diameter. |
| Section Size | Starts at 1/4 in. It is the wire or square across, the triangle's side or the Acme thread's depth. |
| Offset | Shifts the section. |
| Operation | **Join**, **Cut**, **Intersect**, **New Body** or **New Component**. |

## Tips
- A spring: Circular section, New Body.
- An Acme screw: Acme section, Join onto a rod.
- A helical slot: Square section, Cut.

## Where it is
{{ui:DESIGN › SOLID › CREATE}} (open the menu under the group name)

{{show:coil}}
