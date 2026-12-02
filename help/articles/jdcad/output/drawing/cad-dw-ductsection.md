---
program: jdcad
area: DRAWING
kind: guide
commands: [dv.section]
keywords: [duct section, section through duct, section of ductwork, section cut, cut line, cross section of duct, duct elevation, ceiling and structure, bottom of duct, BOD, B=, section A-A, shop drawing section, look the other way, section depth, hangers in section]
related: [cad-dv-section, cad-dv-plan, cad-guide-shop-drawings-takeoff, cad-drawing-edititem, cad-takeoff-heights, cad-guide-takeoff-hangers, suite-ai-control]
order: 31
---
# Duct sections

A duct section cuts the takeoff along a line you draw on a shop drawing's duct plan. It shows the duct the line cuts, what stands behind the cut, and the ceiling and the structure, with their heights.

## Make one
1. Open a shop drawing sheet with a duct plan on it.
2. Click [Section View](cmd:dv.section), then click the duct plan. Or right-click the duct plan and choose **Section View**.
3. Click the start of the section line on the plan. It snaps to points on the plan.
4. Click the end of the line. A line close to horizontal or vertical snaps to straight.
5. Move to the side you want to look from, and click. An arrow at each end of the line shows the way the section looks.
6. Click where the section view goes on the sheet. It can go anywhere: it is not lined up with the plan.

Press {{key:Esc}} to step back one click. At the first click, {{key:Esc}} leaves the command.

## What it shows
- **The duct the line cuts.** A duct the line cuts square, or up to 30 degrees off square, shows its section with an X for supply, or one diagonal for return, exhaust and the rest, as risers are marked on the plan. A duct it crosses at a steeper slant is drawn as it is seen, running back from the cut.
- **Its size and its bottom**, written beside each straight duct the line cuts, like 24x14 and B=9'-11". The height is from the floor. A fitting the line cuts is drawn, with no size or bottom beside it.
- **What stands behind the cut**, as far as the section's depth (10'-0" at first): mains running along the cut with their joints, elbows, transitions, taps, VAV boxes, air devices, flex and units. Only what you would see is drawn. What stands behind something nearer is left out.
- **The ceiling** as a line across the section, with CEILING and its height.
- **The structure** as a line with short slashes over it, with STRUCTURE and its height. With **No ceiling** ticked in Heights…, only the structure shows. Both heights come from the takeoff: set them in [Heights…](cmd:takeoff.heights) in TAKEOFF. Until you do, they come from your Takeoff Standards: the ceiling at **Ceiling (no height given)**, and the structure **Ceiling to structure (no height given)** over it.
- **The hangers**, once they are laid out: each rod a line up to the structure, and a trapeze's strut under its duct. A rod behind its duct is hidden by the duct.

The section line is drawn on the duct plan with its letter at each end and arrows the way it looks. The view is named SECTION A-A, then B-B and so on, with its scale under the name. The letter is picked for you.

## Change it
Double-click the section, or select it and use [Edit](cmd:drawing.editItem).

| Row | What it does |
| --- | --- |
| Scale | The section's own scale. It starts at the duct plan's. |
| Letter | The letter at the ends of the section line. The label follows the new letter. |
| Depth | How far past the section line it looks, from 1'-0" to 100'-0". Type it like 10'-0" or 8'. |
| Look the other way | Tick it and click **OK**, and the section looks from the other side of the line. The arrows on the plan turn with it. |
| Hangers | Untick it to leave the hangers out. |
| Sizes and heights | Untick it to leave out the words: each duct's size and bottom, and CEILING and STRUCTURE with their heights. |
| Label, Show label | Its name, and whether the name shows. |

Each change is one step in Undo.

## Good to know
- Drag the section to move it on the sheet.
- Select it and press Delete to delete it. Deleting the duct plan deletes its sections too: AlmostCAD asks first.
- The section follows the takeoff. Change a duct's size or height in TAKEOFF, and the section shows it the next time you look.
- The sections print in the PDF. In the DXF, the sizes and heights go on their own layer, SECTION-TEXT.

## With AI control
An AI app connected through AI control can make a section too: it gives the line's ends on the plan and the way it looks (north, south, east or west, or left or right of the line). Its answer lists each straight duct the line cuts with its size, top and bottom. See [AI control](help:suite-ai-control).

## Where it is
{{ui:DRAWING › DRAWING › CREATE}}

{{show:dv.section}}
