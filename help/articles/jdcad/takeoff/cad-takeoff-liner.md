---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.liner]
keywords: [duct liner, liner, lined duct, liner thickness, acoustic liner, insulation inside duct, clear inside, inside dimensions, net inside, sheet metal size, outside dimensions, lined duct grows, duct size plus liner, spec, specifications]
related: [cad-guide-takeoff-properties, cad-guide-takeoff-standards, cad-takeoff-standards]
order: 325
---
# Duct Liner…

Sets the job's duct liner, and whether the sizes on the drawings are clear inside.

## How to use it
1. Open a takeoff. Click **Duct Liner…**. The **DUCT LINER** window opens.
2. **Liner**: how thick a lined duct's liner is when its line gives none. Pick 1/2", 1", 1 1/2" or 2", or **The shop's standard** (your Takeoff Standards).
3. **Duct sizes**:
   - **Clear inside: lined duct grows**: the drawings give the air's size. A lined duct's sheet metal is bigger by its liner on every side.
   - **Sheet metal size, as drawn**: a lined duct is made at the size drawn.
   - **The shop's standard**: what your Takeoff Standards say (clear inside, as shipped).
4. **Liner face**: what the air runs over inside the liner. **Faced (the usual)** or **Spray-coated: rougher**. Pressure Drop takes its roughness from it when Fittings is on Formulas (see [Pressure Drop](help:cad-takeoff-pressure)).
5. Click **OK**.

## What it changes
With sizes clear inside, a 24x12 with a 1" liner is made 26x14. The 3D, the heights, the takeoff list and what AlmostCAM gets all use the sheet metal size. The air speed checks keep the drawn size, the air's.

Only lined duct grows. Make a line lined in PROPERTIES: **Wall** > **Lined**. Its **Liner** row can give that one line a liner of its own. See [Properties](help:cad-guide-takeoff-properties).

## What the window tells you
- What the drawings' notes said about the liner or the sizes, when AlmostTakeoff read it there. Many sets say whether the sizes are clear inside. Few give the liner's thickness: that is in the specifications book.
- When the notes say nothing, the shop's Takeoff Standards decide until you set them here.
- Which lines are lined now, or that none is yet.

## Tips
- AlmostTakeoff sets them when the drawings' notes say them, such as DUCT SIZES SHOWN ARE CLEAR INSIDE DIMENSIONS or 1" THICK DUCT LINER. This window shows the note it read, and AlmostTakeoff's CSV says so with what the reading noted about the set.
- The takeoff saves them with it. It is one step in Undo.
- Your shop's own liner and the clear inside check for every job are in [Takeoff Standards](help:cad-guide-takeoff-standards), under Duct liner.

## Where it is
{{ui:TAKEOFF › SETTINGS › STANDARDS}}

{{show:takeoff.liner}}
