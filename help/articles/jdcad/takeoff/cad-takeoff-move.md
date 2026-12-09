---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.move]
keywords: [slide, nudge, relocate, translate, grab, offset up down, drag]
related: [cad-guide-takeoff-move-rotate, cad-takeoff-rotate, cad-guide-takeoff-pick, cad-takeoff-copymove]
order: 130
---
# Move

Moves what is picked. Drag the arrows or type how far. The ducts on each side stretch to stay connected.

## How to use it
1. Pick what to move. See [Pick and drag](help:cad-guide-takeoff-pick).
2. Click **Move** or press {{key:M}}. The **MOVE** window opens and arrows show on the piece.
3. Drag an arrow or a square, or type the distance in **X Distance**, **Y Distance** or **Z Distance**.
4. Click **OK**. **Cancel** puts it back.

## Options
| Option | What it does |
| --- | --- |
| X, Y, Z Distance | How far along each axis. Z is up and down. |
| Z Angle | Turns it in plan (see Rotate). |
| Set Pivot | Puts the turning point where you want it. |

## Tips
- A drag lands on 1/16". Hold {{key:Shift}} to drag free.
- Moved up or down, offsets are made where the piece meets what stays.
- A transition, an offset or a damper only slides along its duct. A tap slides its whole branch along the main, round the main's elbows.
- What a duct is joined to stays joined when you move it: a tee, a unit, the grille under a drop, a VAV box. A box on a branch comes along when the branch's main is moved or turned.
- A tee does not move. The message says "A tee stays where its ducts meet: move a duct on it (or Make It a Tap)".
- Faster: press and drag the piece itself. See [Pick and drag](help:cad-guide-takeoff-pick).

## Where it is
{{ui:TAKEOFF › MODIFY › EDIT}} · key {{key:M}} · right-click list

{{show:takeoff.move}}
