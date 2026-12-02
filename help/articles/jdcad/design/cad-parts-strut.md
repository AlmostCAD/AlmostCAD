---
program: jdcad
area: DESIGN
kind: reference
commands: [part.library, part.insert, fr.insert]
keywords: [strut, unistrut, b-line, channel nut, spring nut, strut nut, square washer, splice plate, flat plate, corner plate, tee plate, 90 degree angle, angle fitting, angled fitting, 45 degree fitting, z fitting, u fitting, strut fittings, perma-green, dura green, hot-dip galvanized, p1000]
related: [cad-part-library, cad-part-insert, cad-fr-insert, cad-parts-hangers, cad-bom]
order: 97
---
# Strut fittings

The Strut and Fittings folder of the [Parts Library](cmd:part.library) has channel nuts and fittings for 1-5/8 in. strut, by their Unistrut and B-Line part numbers. They come at the sizes the makers' current catalogs print: the Unistrut General Engineering Catalog 17A and the B-Line Strut Systems catalog SS-18. Use them with Strut Channel members made with [Insert Frame](cmd:fr.insert).

## What is in the library
| Family | Unistrut | B-Line | What there is |
| --- | --- | --- | --- |
| Channel Nut | 20 | 20 | 1/4-20 to 1/2-13, with spring, short spring, long spring or no spring |
| Square Washer | 6 | 6 | For 5/16 to 7/8 bolts |
| Flat Plate Fitting | 9 | 9 | Splice plates with 2 to 5 holes, corner plates with 3 or 4 holes, tee plates with 4 holes |
| 90° Angle Fitting | 10 | 14 | 1 to 4 holes |
| Angled Fitting | 30 | none yet | 7.5° to 82.5° in 7.5° steps, 2 or 4 holes |
| Z Fitting | 5 | none yet | Offsets from 13/16 to 4-7/8 |
| U Fitting | 5 | none yet | P1363A to P1363E |

- Both makers' fittings are 1-5/8 wide with 9/16 holes. Most plates and 90° angles have their holes 13/16 from the end and 1-7/8 on centers. The short splice plates P1924, P1925, B340 and B557 are 1-5/8 on centers, and angled and Z fittings have their holes where their card's **Holes** line says. A square washer has one hole sized for its bolt.
- Unistrut fittings are 1/4 thick. B-Line prints its fittings 7/32 thick, and they are drawn that way. B-Line's printed weights are those of 1/4 plate, so the weight in the Bill of Materials is about 8 to 17% more than the drawn part weighs.
- An angled fitting is either a **bend** or **apart**. "45° bend" means the second leg bends 45° from straight, so the legs are 135° apart. "45° apart" means the legs themselves are 45° apart. The catalog prints both kinds as a 45° fitting.
- A channel nut is drawn as a block with its tapped hole. Its spring is not drawn. The makers print the thread, thickness and weight but not the length and width: the 3/4 x 1-23/64 size is the one distributors list.

## Find a part
- In the Parts Library, open **Strut and Fittings** and drag a family onto the model. It goes in at its starting size: P1008 channel nut, P1063 square washer, P1065 splice plate, P1026 90° angle, P1546 angled fitting, P3045 Z fitting or P1363A U fitting.
- To get a certain part, type in **Search**. Each part found shows as its own picture with its part number under it. Some searches that work:

| Type | You get |
| --- | --- |
| P1026, N228 | That part number |
| 3/8 channel nut | All the 3/8-16 channel nuts, the ones with a regular spring first |
| 3/8 spring nut, 1/2 short spring nut, no spring nut 3/8 | Channel nuts by thread and spring |
| square washer 1/2 | Square washers for that bolt |
| 4-hole angle, unistrut 90 | 90° angle fittings |
| 45 degree fitting, 45 degree apart | Angled fittings |
| b-line splice plate, corner plate, tee plate | Flat plate fittings |
| hot-dip channel nut 3/8, green epoxy splice plate | Only the parts made in that finish |

- In [Insert Part](cmd:part.insert), pick the family, then the part in the list. Each line is the part number and a few words that tell it apart, like "P1065 2-hole 3-1/2", "P1325 4-1/8 x 3-1/2" or "P1546 45° bend". Type in **Filter sizes (e.g. 3/8)** to narrow it, for example "4-hole" or "short spring". The line under the list says the maker, the holes (for a nut, its thread and spring) and the thickness.

## Putting a fitting on strut
1. Make the strut with [Insert Frame](cmd:fr.insert), Strut Channel family.
2. Drop a fitting on the strut's slot face (the open side), its back or one of its sides. Dropped into the slot or on a lip's rounded edge, it goes on the slot face; on a rounded outside corner, on the face nearest it.
3. The fitting lines up on that face: it sits on the face's center line, at the point along the strut where you let go. A splice plate and the leg of an angle that sits on the face run along the strut. A corner plate has one arm along the strut and one across it, and a tee plate its top bar along and its stem across.
4. One of its holes lands on the center line: a splice plate's end hole, a corner plate's corner hole, the middle hole of a tee plate's top bar, or the hole in the leg of an angle that sits on the face.
5. To turn it, double-click it in the timeline and set **Rotation** in Insert Part.

- A channel nut goes in the slot: dropped on the slot face, the back, a side or a rounded edge of the strut, it hangs under the lips, inside the strut, where a bolt through the fitting above reaches it. On an end face or in a punched hole it goes in as on any part.
- A punched hole in a strut's back (HS, for example) is still a hole: a screw dropped on its edge or wall goes into it.
- A part you drop from the library is anchored to the strut, so it moves with it. In Insert Part, that is **Anchor to Part**.
- On anything that is not a strut, a fitting goes in like any other part: on the face where you let go.

## Names, card and Bill of Materials
- Each part is named by its part number and what it is, like "P1026 2-Hole 90° Angle, 2 x 1-7/8" or "P1008 Channel Nut, 3/8-16 with spring".
- The browser lists them in a Strut Fittings folder under Bodies, beside the Hardware folder.
- The [Bill of Materials](cmd:bom) lists them under STRUT FITTINGS, with the maker in the Detail column and the weight the catalog prints. The strut itself is under FRAMING.
- Click a part to see its card: the maker and finish, its size or legs, its holes, the other maker's part number where the catalogs list one, and the catalog page. A channel nut's card also says which channels it fits and the slip and pull-out loads the catalog prints.
- In Insert Part, **Material** lists the finishes the catalog prints for that part number: Steel, zinc, and for most fittings Hot-dip galvanized and Green epoxy (Unistrut's Perma-Green, B-Line's Dura Green). Unistrut's channel nuts come zinc or hot-dip galvanized. Some B-Line plates and angles have no hot-dip. B-Line's channel nuts, the U fittings and the P2469 Z fitting come zinc plated only, so there is no Material choice for them.

## Not in the library yet
- B-Line's angled, U and Z fittings, Unistrut's other U and Z fittings, wing fittings, post bases and brackets. The catalogs draw these in views whose printed sizes do not settle every leg or hole.
- End caps: neither catalog prints their sizes.
- Pipe and conduit clamps. Beam clamps are in the Hangers and Supports folder: see [Hangers and supports](help:cad-parts-hangers).
- A few fittings whose printed sizes do not agree with their printed weight: P1750, P1028, B132, P1357, P1359 and P1315. Searching for one by its part number names it and says why, like "The parts library has no P1750 yet: the printed legs give a part 12% heavier than its printed weight, so a leg reading is in doubt."

Searching for wing fittings, post bases, end caps, pipe or conduit clamps, or B-Line angled fittings, U fittings or Z fittings says they are not in the library yet.
