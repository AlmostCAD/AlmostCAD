---
program: jdcad
area: DESIGN
kind: command
commands: [emboss]
keywords: [raised text, engrave, stamp, deboss, raised logo, label on part, wrap text on pipe]
related: [cad-extrude, cad-guide-patterns-pipes-construction]
order: 35
---
# Emboss

Emboss raises closed sketch profiles from a face, or sinks them into it. The face can be flat or round.

## How to use it
1. Sketch the closed shapes over the face, on a plane parallel to it or above it.
2. Click **Emboss** (open the menu under **CREATE**) and click the profiles.
3. Click the **Face** to put them on.
4. Type the **Depth**, pick the **Type** and the **Placement**, and click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Profiles | Closed sketch shapes. |
| Face | The face they go on. |
| Depth | How far they stand up or go in. Starts at 1/16 in. |
| Type | **Emboss** (starts here) raises them; **Deboss** cuts them in. |
| Placement | **Project** (starts here) drops them straight onto the face along the sketch's facing, onto the side of the face nearer the sketch. **Wrap to Face** wraps them round a round face, so their width is measured round it. |
| ALIGNMENT | **Horizontal Distance** and **Vertical Distance** move the profiles across the sketch; **Rotation Angle** turns them about their middle. All start at 0. The group starts closed. |

## Tips
- **Wrap to Face** needs a round (cylindrical) face and a sketch on a plane parallel to its axis. It follows the face in strips of at most 4 deg.
- If the profiles are not over the face, the step says "The profiles do not lie over the face".
- The sketch hides after OK, as it does for Extrude.

## Where it is
{{ui:DESIGN › SOLID › CREATE}} (open the menu under the group name)

{{show:emboss}}
