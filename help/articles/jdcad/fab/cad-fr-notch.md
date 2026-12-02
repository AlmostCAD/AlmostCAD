---
program: jdcad
area: DESIGN
kind: command
commands: [fr.notch]
keywords: [cope, coping, fish mouth, saddle cut, tube notch]
related: [cad-guide-steel-frames, cad-fr-trimto, cad-fr-insert]
order: 70
---
# Notch

Notch copes members around another member, so a tube or beam fits snug against the one it crosses.

## How to use it
1. Click **Notch**.
2. Click the **Members to Notch** ("Select members to notch (cope)").
3. Click the **Notching Member**, the one that cuts the notch ("Select the member that cuts the notch").
4. Pick the **Notch Shape**: **Bounding box** or **Member profile**.
5. Set the **Clearance** and click OK.

## Options
| Option | What it does |
| --- | --- |
| Notch Shape | **Bounding box** cuts a box-shaped notch the size of the other member's bounding box plus clearance. **Member profile** cuts its exact shape. |
| Clearance | Extra room around the notching member. Starts at 1/16 in. |

## Tips
- Bounding box is the simple saw cut. Member profile follows the real shape of a tube or a W.

## Where it is
{{ui:DESIGN › STEEL › MODIFY}}

{{show:fr.notch}}
