---
program: jdcad
area: DESIGN
kind: command
commands: [surf.loft]
keywords: [surface loft, blend, transition, rails, square to round]
related: [cad-guide-surfaces, cad-surf-sweep, cad-surf-flat]
order: 403
---

# Loft (surface)

Loft in the SURFACE tab makes a surface through two or more sections, in the order you pick them, and can run along up to two rails.

## How to use it
1. Click **Loft** under **CREATE** in the SURFACE tab.
2. Click the sections in order. Each sketch's curves are one section; the edges of one body are one section; each closed profile is one section.
3. Optional: click the **Rails** box and click one or two rails.
4. Click **OK**.

## Options
- **Profiles**: the sections, in the order picked.
- **Rails**: optional, at most two. With one rail the sections run along it; a second rail holds how they turn.
- **Chain Curves**: one click picks a sketch curve's whole chain.
- **Closed**: the loft comes back round to its first section.
- **Ruled (straight sides)**: straight lines from section to section (without rails).
- **Operation**: New Body or New Component.

## Tips
- Open and closed sections cannot be mixed: the dialog says so.
- A square to round lofted here is freeform: use [Flat Development](cmd:surf.flat) only on flat, cylindrical and conical pieces.

## Where it is
{{ui:DESIGN › SURFACE › CREATE}} (open the menu under the group name)

{{show:surf.loft}}
