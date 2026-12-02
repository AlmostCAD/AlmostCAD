---
program: jdcad
area: DESIGN
kind: guide
keywords: [weldment, structural, skid, stand, frame generator, angle iron, tube frame, saw list, cut list, steel, miter, cope]
related: [cad-fr-insert, cad-fr-cutlist, cad-fr-miter, cad-fr-notch, cad-fr-plate]
order: 20
---
# Steel frames

This guide builds a frame from members on the **STEEL** tab in DESIGN and ends with a cut list for the saw.

## 1. Sketch the frame
1. Start a sketch and draw the frame as lines: the center line of each member. Finish the sketch.
2. You can also use straight edges of a model.

## 2. Place the members
1. Click [Insert Frame](cmd:fr.insert) and click the lines. Or click none: the **FREE MEMBER** group places one straight member from **Start X**, **Start Y** and **Start Z** in a **Direction** for a **Length**.
2. Pick the shape family: W, M, S and HP shapes, C and MC channels, Angles, HSS Rectangular/Square, HSS Round, Pipe, the WT, MT and ST tees, Flat Bar, Square Bar, Round Bar, Plate, T-Slot Aluminum or Strut Channel.
3. Pick a size from the list. Type in the filter box to narrow it, for example 3x3.
4. Click a dot on the drawing to set where the section sits on the line. Up is the sketch normal.
5. Pick **Corners** and click OK.

Every line becomes its own member named by its size, for example "HSS3x3x3/16 (1)".

## 3. Choose how corners meet
The **Corners** choices in Insert Frame are:

| Choice | What you get |
| --- | --- |
| Miter | Both members cut at the angle between them. |
| Butt – long runs through | The longer member goes through; the shorter butts against it. |
| Butt – short runs through | The shorter member goes through. |
| None (square ends) | Square cuts, no joint work. |

Add **Corner Gap** for a weld gap. To change a joint later use the STEEL tab's MODIFY tools:
- [Miter](cmd:fr.miter): miter the corner of two members, with an optional gap.
- [Trim to Member](cmd:fr.trimTo): butt members against another member.
- [Trim/Extend to Face](cmd:fr.trimFace): end members at a flat face or a plane, with an offset.
- [Notch](cmd:fr.notch): cope one member around another (**Bounding box** or **Member profile**, plus **Clearance**).
- [Lengthen/Shorten](cmd:fr.length): change a length at one or both ends.

## 4. Add plates and gussets
1. [Base Plate / End Cap](cmd:fr.plate): click a member near the end, set the plate size and holes (**None**, **1 (center)**, **2** or **4 (corners)**). Use **Inset (end cap)** for a cap.
2. [Gusset](cmd:fr.gusset): click the two members of a corner, then set the legs, thickness and corner clip.

## 5. Read the cut list
1. Click [Cut List](cmd:fr.cutlist).
2. Each line is one item: same section, same length (to 1/16 in) and same end angles. Plates are listed after the members.
3. Click a line to select those members in the model.
4. Under **STOCK**, pick the **Stick** length and type your **Kerf**. The stock table shows how many sticks to order and the drop.
5. Click **Export CSV…** for a spreadsheet or **Print / PDF…** for a saw sheet.

> Shop tip: The stick lengths start at 20 ft, 24 ft and 40 ft and the kerf at 1/8 in. These are starting values. Set your own once and AlmostCAD remembers them.

## Tips
- The list refreshes when you change the frame, so you can keep it open.
- A piece longer than the stick is flagged "over length".
- Weights come from the section's weight per foot.
