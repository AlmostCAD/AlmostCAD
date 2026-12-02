---
program: jdvector
area: View menu
kind: command
commands: [view.snapping]
keywords: [snap, magnet, f3, snap off, pull]
related: [vec-guide-guides, vec-view-snappoint]
order: 630
---
# Snapping

The master switch for snapping. Off, nothing pulls the pointer at all.

## How to use it
1. Press {{key:F3}}, or pick Snapping from the View menu. A check mark shows it is on.
2. A toast says "Snapping on" or "Snapping off".

## Tips
- It works in the middle of a drag too.
- It does not change [Smart Guides](cmd:view.smartGuides), [Snap to Point](cmd:view.snapPoint) or [Snap to Grid](cmd:view.snapGrid). They keep their own state and work again when Snapping comes back on.
- How close the pointer must be is **Snap distance (pixels)** in {{ui:Edit › Preferences…}}.

## Where it is
{{ui:View › Snapping}} · key {{key:F3}}

{{show:view.snapping}}
