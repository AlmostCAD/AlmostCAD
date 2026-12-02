---
program: jdcad
area: DRAWING
kind: guide
commands: [dw.move, dw.copy, dw.rotate, dw.mirrorPick, dw.mirrorDraw, dw.align, dw.offset, dw.array, dw.trimCorner, dw.trimToDuct, dw.createSimilar, dw.pin, dw.unpin, dw.ductMatch, dw.selectAllInstances, dw.selectAllInstancesProject]
keywords: [move duct on the sheet, copy duct, rotate duct, mirror duct, align duct to wall, align to grid, offset duct, array, trim extend, trim extend to corner, create similar, pin, unpin, match properties, select all instances, mv, co, ro, mm, dm, al, of, ar, tr, cs, pn, up, ma, sa, drag duct, stretch duct, nudge, arrow keys, type a distance, temporary dimension]
related: [cad-guide-draw-duct-on-sheet, cad-guide-fix-duct-on-sheet, cad-dw-move, cad-dw-align, cad-dw-pin, cad-dw-ductmatch, cad-dw-selectallinstances]
order: 6
---
# Move and change duct on the sheet

On a shop drawing's duct plan, the MODIFY tools move, copy, turn, mirror, line up and trim the takeoff's duct. Each change goes into the takeoff as one step in Undo. TAKEOFF, the labels and the piece numbers follow.

## The MODIFY group
{{ui:DRAWING › DUCT › MODIFY}} has **Move**, **Copy**, **Rotate**, **Mirror - Pick Axis**, **Align**, **Offset**, **Array** and **Trim/Extend to Corner**. Its menu adds **Mirror - Draw Axis**, **Trim/Extend to Duct**, **Create Similar**, **Pin**, **Unpin**, **Match Properties (Duct)**, **Select All Instances** and **Select All Instances in the Takeoff**.

Pick what to change first, as on the plan: a click, Tab for the whole line, Ctrl+click to add. Align, Offset and the Trim/Extend tools pick as they go.

## Move and Copy
1. Pick what to move. Click **Move**, or type **MV**.
2. Click the point to move from. A duct's end near the pointer is the point.
3. Click where it goes. Turns go in 15° steps and lengths in 1/16". Hold **Shift** for neither. What it would make is drawn in orange.

After the first click you can type how far instead, as when drawing duct: 3', 18", **10'<45**, then **Enter**.

**Copy** (CO) works the same way. It copies duct lines (a piece picked copies its whole line) and air devices. Each click makes another copy. **Enter** or **Esc** ends it.

## Rotate
1. Pick what to turn. Click **Rotate**, or type **RO**. It turns about the middle of what is picked. Press **Space** to put the center where the pointer is.
2. Click where the angle starts, then where it ends. Turns go in 15° steps. Hold **Shift** for any angle.

Or type the angle and press **Enter**. A plain number turns it counter-clockwise; a minus turns it clockwise.

## Mirror
- **Mirror - Pick Axis** (MM): point at a duct (its center line), or at a wall or a grid line of the background. Click to make the copies.
- **Mirror - Draw Axis** (DM): click two points of the line to mirror about.

Mirror makes mirrored copies of the duct lines and air devices picked.

## Align
1. Click **Align**, or type **AL**.
2. Click the line to line up with: a wall or a grid line of the background, or a duct. On a duct, the middle third is its center line and the rest its nearer wall.
3. Click the duct to move onto it. Its wall or center line nearer the click goes onto the line. The straight moves square to itself, and the ducts on each side stretch.

The two must run the same way. Align stays on for the next duct. **Backspace** picks another line to line up with.

## Offset
1. Click **Offset**, or type **OF**. The **OFFSET** window has the **Distance** and **Copy**.
2. Point at a duct. The offset goes on the side the pointer is on.
3. Click. With **Copy** on, a copy of the whole line goes that far over. With it off, the straight moves over instead.

## Array
1. Pick duct lines or air devices. Click **Array**, or type **AR**.
2. In the **ARRAY** window, type the **Number** (the first one too) and pick **Move To**: **Second** (how far apart) or **Last** (the whole row).
3. Click a point, then where the second (or the last) goes. Or type how far.

## Trim/Extend
- **Trim/Extend to Corner** (TR): click the straight at the end of one duct line, then the straight at the end of another. Both run on, or are cut back, to where they cross, and an elbow joins them. The elbow is 90° at most.
- **Trim/Extend to Duct**: click the duct to run onto, then each duct line to carry to it. Each runs on along its own line, or is cut back, and taps on. The first duct stays the one to run onto until you press **Backspace**.

The ends to join must be open or capped. A connected end says to disconnect it first.

## Create Similar
Pick a duct, an air device or a unit, then click **Create Similar** or type **CS**. The tool that makes another starts with its size, type and system: Duct for a duct, Air Device for an air device, Unit for a unit.

## Pin and Unpin
**Pin** (PN) keeps what is picked where it is: a pinned duct line, air device, box or unit is not moved, turned or deleted. A change that would do it is refused: "SA-1 is pinned: unpin it first (Unpin, UP)". A blue pin shows on it when it is picked. **Unpin** (UP) lets it go again. TAKEOFF has Pin and Unpin too, in {{ui:TAKEOFF › MODIFY › EDIT}} (in the menu).

## Match Properties and Select All Instances
**Match Properties (Duct)** (MA) gives one piece's size, height and system to each piece you click: see [Match Properties (Duct)](help:cad-dw-ductmatch). **Select All Instances** (SA) picks every piece like the one picked, on this sheet or in the whole takeoff: see [Select All Instances](help:cad-dw-selectallinstances).

## Drag a piece
With one piece picked, press on it and move the pointer. It is dragged as in TAKEOFF: a straight goes sideways; an elbow's corner moves, and the straights on both sides go with it; an end goes along its line; a transition, offset, accessory or tap slides along its duct; and a whole line, a box or an air device goes anywhere. A tee and a unit do not drag. It lands on 1/16" steps; hold **Shift** for free. While you drag, type a distance and press **Enter**: it moves that far the way you are dragging it. A press without a move is a click, and picks as before.

## The arrow keys
With duct picked and no tool on, the arrow keys move it 1" (in the building, not on the paper) the way the arrow points on the paper. Hold **Shift** for 1'. Each press is one step in Undo. A tee does not move.

## The right-click
A picked piece's right-click has **Move** and **Rotate** (not for a tee), **Copy and Move** and **Mirror** (when a duct line or an air device is picked), **Create Similar** (when one duct, air device or unit is picked), and **Pin**, or **Unpin** when something picked is pinned. A piece's right-click on the plan also has **Select All Instances** (**Visible in View** or **In Entire Project**) and **Match Properties (Duct)**.

PROPERTIES' **Move** and **Rotate** buttons start these on the sheet. They no longer open TAKEOFF.

## The keys
| Keys | Does |
| --- | --- |
| MV | Move |
| CO, CC | Copy |
| RO | Rotate |
| MM | Mirror - Pick Axis |
| DM | Mirror - Draw Axis |
| AL | Align |
| OF | Offset |
| AR | Array |
| TR | Trim/Extend to Corner |
| CS | Create Similar |
| PN | Pin |
| UP | Unpin |
| MA | Match Properties (Duct) |
| SA | Select All Instances |

## Where it is
{{ui:DRAWING › DUCT › MODIFY}}, the keys above, and the right-click of a picked piece

{{show:dw.move}}
