---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.post]
keywords: [g-code, gcode, nc, program, post processor, fanuc, haas, linuxcnc, grbl]
related: [cad-guide-cam-milling, cad-guide-cam-turning]
order: 24
---
# Post Process

Post Process writes the setup's program for its machine's control and checks it before it is saved.

## How to use it
1. Click {{ui:MANUFACTURE > MILLING > ACTIONS > Post Process}}.
2. Pick the setup and the post: Generic Fanuc (mill), Generic Haas (mill), LinuxCNC (mill) or GRBL (router) for a mill; Generic Fanuc (lathe) for a lathe.
3. Set the program number (1 to 9999) and its name. Programs are written in inches (G20): none of the posts needs millimeters.
4. Click **OK** and pick where the program goes. The toast says where it was saved and what the check found. When the check finds an error, a question says what it found before anything is written: **Save Anyway** writes it, **Cancel** keeps it unwritten.

## What the program has
- The program number and name, a list of the tools, G20, the safe start line, each tool change (T M06 and G43 H on a tool changer; a stop for a change by hand on GRBL), the spindle (S M03) and coolant, the work offset on a mill (G54 ...).
- Arcs as G02 / G03 with I and J (helixes with Z), the cutter compensation (G41 / G42 with D, G40) when a contour's compensation is in the control. GRBL has no cutter compensation: a setup with a contour In control or Wear is refused on the GRBL post. Set the contour's Compensation to In computer, or pick another post.
- Drilling as canned cycles (G81, G82, G83, G73, G84, G85, G86 with G98 / G99, then G80) where the post has them; written out as moves where it has not (GRBL, which also has no tapping: taps are left out and said). LinuxCNC writes a tap as a synchronized move (G33.1), not G84.
- A lathe's X in diameters, G50 and G96 for constant surface speed, G76 for threading, G74 for pecking on center.
- Spindle speeds and feeds no faster than the machine's: one past its top speed or top feed is written at the limit and said in the warnings.

## The check
The program is read back the way the control reads it (the canned cycles and LinuxCNC's G33.1 tap included, the cutter compensation worked out: the tool put its radius to the side of the part line) and played on the stock: no move may cut into the model (the same check as Generate's and Simulate's), no arc under G41 / G42 may be as small as the tool's radius (the control would stop with an alarm), it must stay in the machine's travel, its cutting moves must be inside the stock plus the tool, no rapid may go into the stock, every arc must close (its end on its circle), and the tool numbers must be the setup's tools (T, H and D the same number).
