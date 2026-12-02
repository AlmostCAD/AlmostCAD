---
program: jdcad
area: DESIGN
kind: command
commands: [surf.sweep]
keywords: [surface sweep, tube surface]
related: [cad-guide-surfaces, cad-surf-loft]
order: 402
---

# Sweep (surface)

Sweep in the SURFACE tab carries a profile along a path to make a surface body.

## How to use it
1. Click **Sweep** under **CREATE** in the SURFACE tab.
2. Click the profile: sketch curves, edges or a closed profile.
3. Click the **Path** box and click the path: sketch curves or edges joined in one chain.
4. Pick the **Orientation** and click **OK**.

## Options
- **Profile**: what is swept: sketch curves, edges or a profile.
- **Path**: sketch curves or model edges, one connected chain.
- **Chain Curves**: one click picks a sketch curve's whole chain.
- **Orientation**: Perpendicular (the profile turns with the path) or Parallel (it keeps its own direction).
- **Operation**: New Body or New Component.

## Tips
- A tight bend in the path or a profile far from it can stop the sweep: the dialog says so.

## Where it is
{{ui:DESIGN › SURFACE › CREATE}} (open the menu under the group name)

{{show:surf.sweep}}
