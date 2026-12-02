---
program: jdcad
area: DESIGN
kind: command
commands: [fr.insert]
keywords: [structural steel, beam, tube, angle iron, channel, pipe, bar, weldment, member, frame generator, HSS, unistrut, strut channel, b-line, p1000, back-to-back strut, t-slot]
related: [cad-guide-steel-frames, cad-fr-miter, cad-fr-cutlist, cad-fr-plate, cad-parts-strut, cad-parts-hangers]
order: 10
---
# Insert Frame

Insert Frame places steel members along sketch lines or straight edges, or one free member where you say. You pick the shape and size, and AlmostCAD builds each member to length.

## How to use it
1. Sketch the frame as lines (a rectangle, a skid, a stand) and finish the sketch. Straight model edges work too.
2. Click **Insert Frame**.
3. Click the lines or edges ("Select sketch lines or edges, or none"). Each one becomes a member. To place one straight member free instead, click none and fill in **FREE MEMBER** (see below).
4. Pick the shape **family**, then a size in the list. Type in the filter box (for example 3x3) to narrow the list.
5. Click a dot on the little drawing to set where the section sits on the line.
6. Pick **Corners**: **Miter**, **Butt – long runs through**, **Butt – short runs through** or **None (square ends)**.
7. Click OK.

## A free member
You do not need a sketch. With nothing picked in **Path**, a **FREE MEMBER** group shows:
- **Start X**, **Start Y**, **Start Z**: where the member starts (the origin to start).
- **Direction**: +X, -X, +Y, -Y, +Z or -Z. A level member lies with the section's up along +Z. A standing one (+Z or -Z) has it up along +Y.
- **Length**: how long it is (48 in to start, then the last one you used).

The values are like Rotation and Offset: type an expression, change them later and drive them from a parameter. The same handle as [Move/Copy](cmd:move) shows on the start point: drag an arrow or a square to slide it (1/16 in steps, {{key:Shift}} drags free) and type a number in the box by it. The section, the placement dot, Rotation, the offsets, Mirror Section and Extend Start and End work on it as on a sketch line. Strut channel goes in the same way. Move it afterward with [Move/Copy](cmd:move), like any other member. Pick a sketch line or an edge and the FREE MEMBER group goes away.

## Shape families
W, M, S and HP shapes, C and MC channels, Angles, HSS Rectangular/Square, HSS Round, Pipe, WT, MT and ST tees, Flat Bar, Square Bar, Round Bar, Plate, T-Slot Aluminum and Strut Channel. The bar families list common stock sizes.

Strut Channel has these Unistrut 1-5/8 in. channels: P1000, P1100, P2000, P3000, P3300, P4000, P4100, P4400, P4520, P5000 and P5500, each with its back-to-back pair (P1001, P1101 and so on), and B-Line's B52. Each single channel also comes with a punched back: T (slots), HS (holes), SL (long slots) or KO (knockouts) after its number, like P1000T. The Unistrut channels' weights and section properties are the ones Unistrut's catalog 17A prints (P1000 is 1.89 lb/ft); B52's are B-Line's. A punched back weighs the plain channel's weight less the punched metal (P1000T is 1.85 lb/ft, as printed), and its section properties are the plain channel's. To bolt fittings and channel nuts to a strut, see [Strut fittings](help:cad-parts-strut).

A beam clamp from the Parts Library goes on the flange of a W, M, S or HP shape, a C or MC channel, a WT, MT or ST tee, or an angle's leg, and grips it at the flange thickness the shape's table gives. To hang a rod from a beam, see [Hangers and supports](help:cad-parts-hangers).

## Options
| Option | What it does |
| --- | --- |
| Rotation | Turns the section around the line. |
| Offset X, Offset Y | Slides the section sideways from the line. |
| Mirror Section | Flips the section left to right. |
| Extend Start, Extend End | Makes the member longer (or shorter, with a minus) at each end. |
| Corners | How members meet where lines join. |
| Corner Gap | Gap at those corners (hidden when Corners is None). |
| Start X, Start Y, Start Z, Direction, Length | A free member's start, way and length. Shown only with Path empty. |

## Tips
- The placement dots: up is the sketch normal. On a closed loop, a dot on the left keeps the section inside the loop and one on the right puts it outside.
- AlmostCAD remembers your last shape, size, placement and corner choice for the next time.
- Each member is its own body, named by its size, for example "HSS3x3x3/16 (1)".
- The [Cut List](cmd:fr.cutlist) reads these members.

## Where it is
{{ui:DESIGN › STEEL › CREATE}}

{{show:fr.insert}}
