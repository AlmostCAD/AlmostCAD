---
program: jdcad
area: DESIGN
kind: command
commands: [fillet]
keywords: [round edge, radius edge, round over, soften edge, F key, break edge, variable radius, chord length, radius type, radius points, taper fillet, fillet failed, red edges, asymmetric fillet, two distances, elliptical round, rule fillet, all edges, between faces, rounds only, fillets only]
related: [cad-chamfer, cad-presspull, cad-sk-fillet, cad-guide-solids, cad-guide-edges-threads]
order: 41
---
# Fillet

Fillet rounds the edges of a solid. The round can be one radius all along, sized by the distance across it, change from one end of the edge to the other, or reach a different distance onto each face. A Rule Fillet rounds every edge of the faces or bodies you pick, or the edges where two sets of faces meet.

## How to use it
1. Click **Fillet** or press {{key:F}}.
2. Leave **Type** at **Fillet** to pick edges, or set it to **Rule Fillet** (below).
3. Click the edges to round in the **Edges** box. Pick as many as you like.
4. Pick the **Radius Type**. It starts at **Constant**.
5. Set the **Radius**. It starts at 1/4 in.
6. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Type | **Fillet**: the edges you pick. **Rule Fillet**: the edges a rule finds. |
| Edges | The edges to round. Click a picked edge again to drop it (with Variable, hold {{key:Ctrl}} or {{key:Shift}} as you click). |
| Radius Type | **Constant**: one radius all along. **Chord Length**: the round is sized by the straight distance across it. **Variable**: the radius changes along the edge. **Asymmetric**: a different distance onto each face. |
| Radius | The radius, for Constant. |
| Chord Length | The distance across the round, for Chord Length. On a square edge a 1/2 in chord is about a 0.354 in radius. |
| VARIABLE RADIUS | For Variable: the **Start Radius** and **End Radius**, then the points you add, each with its own **Point 1 Radius** and **Point 1 Position** (then Point 2, and so on). **Add Point** adds one; **Remove Point** takes off the last one. |
| ASYMMETRIC | For Asymmetric: **Distance 1** (starts at 1/4 in) and **Distance 2** (starts at 1/2 in), how far the round reaches onto each face, and **Flip**, which swaps the faces. |
| RULE | For Rule Fillet: **Rule**, **Faces/Bodies**, **Faces 2**, **Radius** (starts at 1/8 in) and **Rounds/Fillets**. |

## Asymmetric
- On a square edge the round is a quarter of an ellipse: Distance 1 along one face, Distance 2 along the other. With equal distances it is the same as a Constant fillet.
- It goes on a straight edge between flat faces (or round faces that run along the edge), and on a round edge whose faces are flat or round about its center, like the rim of a disc or the edge of a hole.
- Other edges are refused in words, with the edge in red: "This edge can't take the fillet: it is neither straight nor round".
- A distance that runs off the face beside it is refused: "the size is bigger than the faces beside it allow".

## Rule Fillet
- **Rule**: **All Edges** rounds every edge of the faces or bodies you pick in **Faces/Bodies**. **Between Faces** rounds only the edges where a face of **Faces 1** meets a face of **Faces 2**.
- **Rounds/Fillets**: **Rounds and Fillets** takes every edge, **Rounds Only** the outside edges, **Fillets Only** the inside edges.
- Edges where faces run smoothly into each other have no corner and are left out.
- The edges are found again each time the timeline is worked out, so an edge a later change adds to those faces is rounded too.

## Variable radius
- The canvas tags each end of the round: **Start** with the Start Radius and **End** with the End Radius. Each point has a tag too, like **Point 1 · 3/8"**.
- **Position** is how far along the edge the point is, from the start: 0.5 is the middle. The arrow keys move it by 0.05.
- Click a picked edge to put a point right where you click. To drop the edge instead, hold {{key:Ctrl}} or {{key:Shift}} and click it.
- A fillet takes up to 8 points.
- An edge that goes all the way round, like the edge of a hole, has one tag, **Start / End**. Give it the same Start Radius and End Radius.

## When it can't be made
The message in the dialog says how many edges can't take the fillet and why, and those edges turn red in the canvas. The rest of your picks stay as they are. Use a smaller size, or click the red edges to drop them.

## Tips
- Pick edges before you open the dialog and they are used right away.
- Each size becomes a parameter you can change later in [Change Parameters](cmd:parameters).
- To cut the edge flat instead of round, use [Chamfer](cmd:chamfer).

## Where it is
{{ui:DESIGN › SOLID › MODIFY}} · key {{key:F}}

{{show:fillet}}
