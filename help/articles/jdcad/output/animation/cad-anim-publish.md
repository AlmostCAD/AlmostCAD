---
program: jdcad
area: ANIMATION
kind: command
commands: [anim.publish]
keywords: [video, mp4, movie, gif, turntable, export animation, record, h.264, 1080p, 4k]
related: [cad-guide-storyboards, cad-anim-newstoryboard, cad-render-final]
order: 20
---
# Publish Video

Publish Video saves a storyboard, a motion study or a turntable as an MP4 video (H.264) or an animated GIF that loops.

## How to use it
1. Click **Publish Video** (ANIMATION › PUBLISH; also in RENDER's RENDER menu and DESIGN's MOTION menu). The PUBLISH VIDEO box opens.
2. Pick the **Source**, the **Size**, the **Frame Rate**, the **Format** and the **Background**.
3. Click **Publish**. A PUBLISHING VIDEO box counts the frames ("frame 12 of 120"), with **Cancel**.
4. Choose where to save it. The message says "Video saved:" with the path, the frames and the size.

## Options
| Option | What it does |
| --- | --- |
| Source | Each storyboard ("Storyboard: Storyboard1"), each motion study ("Motion Study: …"), or **Turntable** (one turn about the view). It starts on the workspace's own: the storyboard in ANIMATION, the turntable in RENDER. |
| Turntable Seconds | How long one turn takes (Turntable only). |
| Size | 720p (1280 x 720), 1080p (1920 x 1080) or 4K (3840 x 2160). |
| Frame Rate | 24, 25, 30 or 60 frames a second. |
| Format | **MP4 video (H.264)** or **Animated GIF (loops)**. A GIF is at most 1280 wide and 600 frames. It plays at most 50 frames a second, so a GIF at 60 is made at 50. It plays as long as the video asks. |
| Background | **As on screen** or **White**. |

The line under the options says how many frames and how long, or what to fix.

## Tips
- The model is drawn the way the view shows it, in the look on screen (RENDER's scene in RENDER). It moves on screen while it records and goes back where it was after: nothing to undo.
- A storyboard or a motion study with nothing in it has no length: add actions first.
- [Record Animation…](cmd:motion.record) still saves a motion study as a GIF, as before.

## Where it is
{{ui:ANIMATION › PUBLISH › Publish Video}}

{{show:anim.publish}}
