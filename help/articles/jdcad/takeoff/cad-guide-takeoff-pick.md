---
program: jdcad
area: TAKEOFF
kind: guide
commands: []
keywords: [select, pick duct, tab key, whole line, ctrl click, multi select, drag duct, grab, press and drag, double click, right click menu, escape]
related: [cad-guide-takeoff-move-rotate, cad-guide-takeoff-connectors, cad-guide-takeoff-properties, cad-takeoff-move]
order: 60
---
# Pick and drag

In TAKEOFF a click picks one fitting. {{key:Tab}} picks the whole line. You can drag a piece to move it. Everything you do is one step in Undo.

## Pick a fitting
1. Move the pointer over the duct. The piece under it lights up, and the hint line says what a click does.
2. Click. That piece is picked, and the PROPERTIES panel shows it.

You can pick a straight, an elbow, a transition or offset, a damper, a tap, a cap, a riser or drop, a box, a diffuser or grille, and a runout and its flex.

Seen from straight above, a riser shows the way the sheets draw a duct going up: its top with an X for supply, or one diagonal for return, exhaust or outside air. Click it there to pick it. A rooftop unit stands over its risers: put the units away with the eye on the browser's **Units** folder to reach them.

## Pick the whole line with Tab
1. Hold the pointer over the duct. Do not click yet.
2. Press {{key:Tab}}. The whole duct line lights up. The hint says "Click picks the duct line".
3. Press {{key:Tab}} again. Now the line and everything that hangs on it lights up: its branches, the boxes, the diffusers.
4. Press {{key:Tab}} once more to come back to the fitting. {{key:Shift+Tab}} goes the other way.
5. Click to pick what is lit.

A box or a diffuser has only two steps: the piece, and the whole piece.

## Pick more than one
- {{key:Ctrl}}+click a piece to add it. {{key:Ctrl}}+click one that is picked to take it away.
- When more than one thing is picked, PROPERTIES shows what they all have in common.

## Pick the line and fly to it
Double-click a piece. The whole line is picked and the view goes to it. This is handy from a long list.

## Let go
- Click on empty space.
- Press {{key:Esc}}. It stops a tool that is running.

## Right-click
Right-click a piece. What is under the pointer is picked, and a list opens with what can be done to it. Disconnect, Delete and Properties (at the bottom) are in it, with extras for that piece such as Flex to a Duct, Extend from Here, Split, Add Accessory, **Cap End** (on a straight at an open end), **Meets Existing Duct** (on a straight at an open or capped end) and **Grille on End** (on a straight at an open or capped end). With nothing picked, it offers Duct, Add Fitting, Flex, Air Device and Unit.

While a tool is running (drawing duct, extending, adding an accessory or a fitting, moving), a right-click offers **Cancel**, the same as {{key:Esc}}, and **OK** where the tool can finish, the same as {{key:Enter}}.

## Drag a piece
1. Put the pointer on a piece that can be dragged.
2. Press and move. A press that does not move is only a click.
3. The duct is drawn as it will be, and the hint shows how far.
4. Let go to keep it. Press {{key:Esc}} before letting go to put it back.

A drag lands on 1/16". Hold {{key:Shift}} to drag free.

| You drag | What moves |
| --- | --- |
| A straight | It goes sideways, square to itself. The ducts on each side stretch. Its elbows stay as they are. |
| An elbow | Both legs go sideways. The corner follows the pointer. |
| A tap | The whole branch slides along the main. |
| A transition, an offset or a damper | It slides along its duct. |
| An end (a cap, an open end, a riser, a drop) | Its straight gets longer or shorter. |
| A whole line (Tab), a box or an air device | It goes anywhere in plan. What is on it comes along. |

A tee and a unit cannot be dragged. To move a tee, move a duct on it, or make it a tap. To move a unit, pick it and click **Move**: the ends of its ducts come along.

## Tips
- Typing a distance is more exact. Use [Move](help:cad-guide-takeoff-move-rotate).
- The small rings at the ends are connectors. They have their own drag. See [Connectors](help:cad-guide-takeoff-connectors).
- If something will not go there, the hint tells you why.
