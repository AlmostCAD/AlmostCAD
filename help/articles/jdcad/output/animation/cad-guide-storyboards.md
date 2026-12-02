---
program: jdcad
area: ANIMATION
kind: guide
commands: []
keywords: [animation, storyboard, video, time bar, keyframes, explode animation, turntable, mp4, gif]
related: [cad-anim-newstoryboard, cad-anim-transform, cad-anim-explodeall, cad-anim-view, cad-anim-showhide, cad-anim-opacity, cad-anim-publish]
order: 5
---
# Storyboards and videos

The ANIMATION workspace makes short videos of the design: the camera flying round it, parts moving into place, the design exploding and going back together, parts hidden or faded. Each storyboard is a time bar of actions; a design keeps several, saved with it.

## The ANIMATION workspace
- Switch to ANIMATION from the workspace menu (after RENDER).
- The **STORYBOARD** time bar takes the timeline's place at the bottom: the storyboard tabs and **+** at its top left, **To the start**, **Play** and **To the end** and the time at its top right, then a row per thing that acts (Camera, Explode, each component).
- Leaving ANIMATION puts the design back exactly as it was, the view too.

## Build a storyboard
1. Click on the time bar's scale to put the playhead where the next action starts.
2. Add an action:
   - [Transform Components](cmd:anim.transform): move and turn components.
   - [Auto Explode: One Level](cmd:anim.explodeOne) or [Auto Explode: All Levels](cmd:anim.explodeAll), and [Collapse](cmd:anim.collapse).
   - [Capture View](cmd:anim.view): the camera moves to the view on screen.
   - [Show / Hide](cmd:anim.showHide) and [Opacity](cmd:anim.opacity).
3. The first action makes Storyboard1; [New Storyboard](cmd:anim.newStoryboard) or **+** makes another.

## Change the timing
- Drag an action's bar to move it, or its right end to make it longer or shorter: a tenth of a second at a time ({{key:Shift}} for a hundredth). Each drag is one undo step.
- Double-click a bar (or right-click › **Edit…**) to change its values; right-click › **Delete**, or pick it and press {{key:Delete}}.
- Click or drag on the scale to see any time; {{key:Space}} on the time bar plays and pauses.

## Make the video
Click [Publish Video](cmd:anim.publish), pick the storyboard, the size (720p, 1080p or 4K) and the frame rate, MP4 or GIF, and **Publish**.

## Tips
- Actions run in the order they start. Two moves of the same part add up.
- The model never changes: storyboards only show it moving.
- Publish Video also saves a motion study or a turntable.
