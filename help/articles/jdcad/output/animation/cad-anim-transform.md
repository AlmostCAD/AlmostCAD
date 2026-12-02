---
program: jdcad
area: ANIMATION
kind: command
commands: [anim.transform]
keywords: [move, rotate, turn, keyframe, animate part, transform components]
related: [cad-guide-storyboards, cad-anim-explodeall, cad-anim-view]
order: 11
---
# Transform Components

Transform Components moves and turns components (or bodies) over a time on the storyboard, from the playhead.

## How to use it
1. Put the playhead where the move starts (click on the time bar).
2. Click **Transform Components**. The TRANSFORM COMPONENTS box opens.
3. Click the components to move. A click on a body picks the component it is in; a body at the top level is picked by itself.
4. Drag the handle: the arrows and squares move them, the rings turn them. Or type **Move X**, **Move Y**, **Move Z**, pick **Rotate About** and type the **Angle**.
5. Set **Start (s)** and **Duration (s)**. The canvas shows them where they end up.
6. Click **OK**. The move goes on the time bar, in the components' row.

## Options
| Option | What it does |
| --- | --- |
| Components | What moves. |
| Move X, Move Y, Move Z | How far they move. |
| Rotate About | X Axis, Y Axis or Z Axis, through the middle of what moves. |
| Angle | How far they turn. |
| Start (s) | When the move starts, in seconds. It starts at the playhead. |
| Duration (s) | How long the move takes. 1 second unless you change it. |

## Tips
- The move goes from where the components are at its Start to there, easing in and out.
- The model does not change: the storyboard only shows it moving.
- Double-click its bar on the time bar to change it later.

## Where it is
{{ui:ANIMATION › TRANSFORM › Transform Components}}

{{show:anim.transform}}
