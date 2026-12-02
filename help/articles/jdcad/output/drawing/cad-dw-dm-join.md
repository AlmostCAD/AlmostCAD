---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dm.join, dw.dm.explode, dw.dm.reverse, dw.dm.overkill, dw.dm.pedit]
keywords: [join drafting, make one polyline, explode, take apart, reverse, run the other way, overkill, doubled lines, duplicates, edit polyline, pedit, add vertex, remove vertex, straighten, make an arc, close, open, decurve, spline fit, jo, pe]
related: [cad-guide-modify-drafting, cad-dw-dm-break]
order: 69
---
# Join, Explode, Reverse, Overkill and Edit Polyline

## Join (JO)
Pick the drafting. Lines that run on from each other become one line. Arcs of one circle become one arc. Lines and arcs that meet end to end become one polyline. Only drafting on the same view, or all on the paper, is joined.

## Explode
Pick the drafting to take it apart:
- A polyline comes apart into lines and arcs.
- A filled region becomes its outlines.
- A double line becomes lines.
- A symbol becomes its lines, circles and arcs. Its filled parts become outlines, and its text goes.
- A donut becomes circles.
- An arrow becomes its line and its head.

## Reverse
Pick lines, arcs, polylines, splines or arrows. Each runs the other way. An arrow points back, and a line style's pattern starts from the other end.

## Overkill
Drafting lines drawn twice over each other are taken out. Lines of one style on the same view that lie along each other and overlap become one. It works on straight lines only (not arcs or polylines): the ones picked, or with nothing picked every drafting line of the sheet that is not pinned.

## Edit Polyline (PE)
Click a polyline. A line or an arc becomes one. Then click on it to do what **Action** says:
- **Add a Vertex**: click a side where the new point goes.
- **Remove a Vertex**: click the point to take out.
- **Straighten a Side**: click the side.
- **Make a Side an Arc**: click the side, then a point the arc goes through.

The buttons work on the whole polyline:
- **Close / Open**
- **Join What Touches It**: lines, arcs and polylines whose ends meet its ends.
- **Straighten All (Decurve)**
- **Make It a Spline**
- **Reverse**

## Where they are
{{ui:DRAWING › DRAFT › TRIM}} menu · the keys JO, PE

{{show:dw.dm.join}}
