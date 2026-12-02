---
program: jdcad
area: DESIGN
kind: reference
commands: [part.library, part.insert, fr.insert]
keywords: [hangers, supports, hangers and supports, beam clamp, c-clamp, c-type clamp, flange clamp, wedge clamp, wide jaw clamp, universal beam clamp, wide throat beam clamp, strut-to-beam clamp, strut beam clamp, top beam clamp, welded beam clamp, retainer strap, retaining strap, beam clamp strap, swivel nut, upper attachment, rod coupling, coupling nut, coupler nut, reducing coupling, concrete insert, continuous insert, cast-in insert, insert channel, unistrut, b-line, pfl050, 67ss, b3036l, b3033, b3034, b303, b321, p2898, p2899, p2785, b441, b760, b351l, p2894, p2895, p2896, p8000, p8001, plf, p1654a, b3362, b312, p2679, hrcn, b655, b656, b22-i, b32-i, b52-i, p3300, threaded rod, hang a rod, rod from a beam, malleable iron, defender]
related: [cad-part-library, cad-part-insert, cad-parts-strut, cad-fr-insert, cad-bom]
order: 98
---
# Hangers and supports

The Hangers and Supports folder of the [Parts Library](cmd:part.library) has what a rod hangs from: beam clamps for rod, strut-to-beam clamps, retainer straps, rod couplings, swivel nuts and continuous concrete inserts, by their Unistrut and B-Line part numbers. They come at the sizes the makers' current catalogs print: the Unistrut General Engineering Catalog 17A and the B-Line Strut Systems catalog SS-18. Open it from {{ui:DESIGN › SOLID › INSERT › Parts Library}}. Put a beam clamp on a beam made with [Insert Frame](cmd:fr.insert), then hang a Threaded Rod (the Fasteners folder) from it.

## What is in the library
| Family | Unistrut | B-Line | What there is |
| --- | --- | --- | --- |
| Beam Clamp | PFL050; PLF3050 to PLF9100 (8); P2894 (3), P2895 (4), P2896 (4), P2897; P2898-37, -50, -75 and -87; P2899-50, -62 and -75; P1648S to P1653S; P2398S, P2401S, P2403S, P2405S; P2675, P2676; P8000, P8001 (48 with the strut-to-beam clamps) | 67SS-3/8 and -1/2; B3036L-3/8 to -3/4 (4); B351L-3/8 to -7/8 (5); B3033-5/8 and -3/4; B3034-3/8 and -3/4; Fig. 65 (2) and Fig. 66 (3); B303 to B309; B321-1 to B321-5; B210, B210A, BC442 (45 with the strut-to-beam clamps) | Clamps for 1/4-20 to 1-8 rod, for flanges up to 3-3/4 thick: flange clamps, C-clamps, wedge and wide jaw clamps, universal and wide throat clamps, welded beam clamps, top beam clamps |
| Beam Clamp (strut-to-beam) | P2785, P2786, P2787; P1272S, P1985S, P1986S beam clips | B441-22, B441-22A; B760-22 and B760-22A with a J4, J6, J9 or J12 J-hook (8) | Clamps that hold strut under a beam's flange |
| Retainer Strap | P1654A to P1661A (8) | B3362 to B3365, each 6, 8, 10 and 12 long (16); Fig. 69 (69-3/8-L to 69-3/4-L) and Fig. 69R (69R-3/8-L, 69R-1/2-L); B312-6, -9, -12, -15 (26) | Straps that hold a beam clamp on its beam, from the clamp's rod across the flange |
| Swivel Nut | P2679-4, -6, -8 (3) | | Nuts for 1/4-20, 3/8-16 and 1/2-13 rod |
| Rod Coupling | HRCN025 to HRCN100 (9) | B655-1/4 to B655-1 (8), B656 reducers (5) | Couplings for 1/4-20 to 1-8 rod, and reducing couplings from 3/8 x 1/4 to 7/8 x 3/4 |
| Concrete Insert | P3300 series (18 lengths, P3354 to P3370) | B22-I, B32-I and B52-I (19 lengths each, 12 to 240 in.) | Continuous inserts: strut channel with anchors, set in the concrete with the slot down |

- The hanger parts are drawn from the makers' catalog pictures. Every size the catalog prints is used exactly. A size it does not print is read off a distributor's listing of the part or off the maker's drawing, measured to scale against a size printed on the same view (a set screw to the nearest standard size). A size that nothing else gives is worked out from the printed weight, like a coupling's size across the flats. The Note on the part's card names the sizes that were not printed.
- Each part's solid is weighed against its printed weight. A clamp drawn from its picture weighs within 25% of it; a part that would not is not in the library yet (see the end of this page). The Bill of Materials always uses the printed weight.
- The PFL050 is malleable iron, with a cup point set screw (3/8-16 x 1-7/8, square head) and lock nut. Its rod hole is past the flange's edge, so the rod hangs beside the flange. Its body width is not printed: it is drawn 13/16 wide, read off the top view, widening to 1 at the back.
- The 67SS-3/8 and 67SS-1/2 are stainless steel bar bent round at the back, with a set screw (3/8-16 x 1-1/2 or 1/2-13 x 2, square head) and lock nut. Their rod hole is tapped in the lower leg, 1-5/8 back from the front of the legs, so the rod hangs under the flange. They are UL listed.
- The B3036L (malleable iron) has round bosses at its front: the set screw and lock nut come down through the upper one, over the rod's tapped hole in the lower one.
- The B3033 and B3034 wedge clamps (malleable iron) lie with their wide jaw on top of the flange. The set screw comes up through the lower jaw, with its lock nut, and the rod hangs from the back, past the flange's edge.
- The P2898 universal and P2899 wide throat clamps are steel plate bent into a C. The top jaw lies on the flange, the set screw comes up through the bottom jaw, and the rod is tapped into the bottom jaw at the back.
- The B303 to B309 and the B321 are steel pressed into a channel C. The flange passes through the notch in its side walls and lies on them; the set screw comes down onto it, and the rod hangs under it.
- The B210, B210A and BC442 are steel plate bent into a C, with the set screw at the top and the rod hole at the bottom.
- B-Line's B351L and Fig. 65 and 66 and Unistrut's P2894 to P2897 are C-clamps with a set screw and lock nut; Unistrut's welded beam clamps (P1648S to P1653S, P2398S to P2405S) and its P2675 and P2676 have a set screw too.
- The P8000 and P8001 (ductile iron) are top beam clamps: they go only on a top flange's edge, and the rod hangs past the edge.
- The PLF flange clamps have no set screw: the rod and its nuts pull the two jaws together on the flange. The rod and nuts are not part of them.
- The P1272S, P1985S and P1986S beam clips hook a strut channel under the flange; no rod hangs from them.
- The P2785, P2786 and P2787 are a steel plate that lies on top of the flange and hangs 7/8 past its edge, with a 3/8 U-bolt that comes down past the edge and wraps the strut under the flange (1-5/8, 3-1/4 or 6-1/2 deep strut). They are used in pairs.
- The B441-22 and B441-22A are the L plate alone: the U-bolt or J-bolt and nuts are ordered separately. Each B760 part number is the plate, a B500 U-bolt for the strut, a B701 J-hook that runs under the flange and hooks over its far edge, and three nuts. The J-hook's length suits the flange's width: J4 for flanges 4 to 5-7/8 wide, J6 for 6 to 8-7/8, J9 for 9 to 11-7/8 and J12 for 12 to 14-7/8.
- The strut is not part of a strut-to-beam clamp: put it in with Insert Frame.
- A retainer strap is a flat steel strap (the Unistrut ones 12 gage, the B-Line ones 14 gauge or thicker) with a hole for the clamp's rod at one end. The P1654A and P1655A have their hole in a tab bent up 7/8 at that end; the B3362 to B3365 end in two legs. Fig. 69 and 69R are ordered to any length and bent on site: they are drawn 6 long, the length their printed weight is for (69R's end is a narrow tail with a slot for the rod). A swivel nut (P2679) is a square nut with a chamfered top; its size across the square is worked out from the printed weight.
- A coupling is a plain hex with its tapped hole, the length the catalog prints. Neither catalog prints its size across the flats, so that size is worked out from the printed weight. A reducing coupling (B656) has a different thread at each end.
- A continuous insert is strut channel (B22, B32, B52 or P3300: the same sections as Insert Frame's P1000, P3000, B52 and P3300) with anchor tabs bent up out of its back: 1-1/2 high, every 4 in. on the B-Line inserts and every 8 in. on the P3300 series. The B-Line inserts are drawn with their end caps (B205, B206 or B220). The styrofoam fillers, and Unistrut's closure strip and end caps, are not drawn.

## Find a part
- In the Parts Library, open **Hangers and Supports** and drag a family onto the model. It goes in at its starting size: the 67SS-3/8 beam clamp, the P1656A strap, the HRCN037 coupling, the P2679-6 swivel nut or the B22-I-24 insert.
- To get a certain part, type in **Search**. Each part found shows as its own picture with its part number on the first line. Some searches that work:

| Type | You get |
| --- | --- |
| PFL050, 67SS-1/2, B303, P2898-50, HRCN050, B656-1/2 x 3/8 | That part number |
| B655, 67SS, HRCN, B321, P2898 | That part number series |
| 3/8 beam clamp, 1/2 rod beam clamp | Beam clamps for that rod |
| beam clamp 3/4 flange | Only the clamps that take a 3/4 thick flange |
| wedge clamp, wide jaw clamp, universal beam clamp, wide throat beam clamp | That kind of clamp |
| strut to beam clamp, unistrut to beam clamp | The strut-to-beam clamps |
| top beam clamp, flange clamp | The P8000 and P8001; the flange clamps |
| retainer strap, B3363, 3/8 swivel nut | Straps and swivel nuts |
| b-line beam clamp, unistrut beam clamp, clear flange clamp | Beam clamps by maker or rod hole |
| 3/8 coupler nut, 1/2 rod coupling | Both makers' couplings for that rod |
| reducing coupling 1/2 to 3/8 | The reducing coupling |
| B22-I-120, P3359, P3300 insert 4 ft | That insert length |
| b22 insert 30 in | A B22-I cut to 30 in. |
| 1/2 coupler nut stainless, B22-I-120 green | Only the parts made in that finish |

- A flange no clamp here takes is said: "beam clamp 4 inch flange" gives "The parts library has no beam clamp for a 4 flange yet (the thickest flange its clamps take is 3-3/4)."
- A part asked for in a finish it is not made in is said, with what it comes in: "hrcn050 stainless" gives "The parts library has no HRCN050 in stainless: it comes zinc or Defender."
- In [Insert Part](cmd:part.insert), pick the family, then the part in the list. Each line is the part number and a few words that tell it apart, like "PFL050 9/16 clear", "67SS-3/8 3/8-16", "P2785 for strut", "P1656A 9 long", "HRCN050 x 1-3/4" or "B22-I 1-5/8 deep". Type in **Filter sizes (e.g. 3/8)** to narrow it, for example "1/2-13" or "clear". The line under the list says the maker, the rod and the flanges a clamp takes, a coupling's thread and length, or an insert's channel and anchors.
- For an insert, **Length** lists each printed length with its part number, like 24" B22-I-24. A length the catalog does not print (found with Search) stays on the list.

## Putting a beam clamp on a beam
1. Make the beam with [Insert Frame](cmd:fr.insert): a W, M, S or HP shape, a C or MC channel, a WT, MT or ST tee, or an angle.
2. Drop a beam clamp anywhere on the member: the web, a flange, its edge, a fillet or an end.
3. The clamp goes on the edge of the flange nearest where you let go, at that point along the member. Its jaws go around the flange's edge and its set screw comes down onto the flange. On the wedge clamps, Fig. 65 and 66, and the P2898 and P2899, the jaw lies on top of the flange and the set screw comes up from below. Its rod hole is straight up and down.
4. Only a flange lying flat takes a clamp: a top or bottom flange, or an angle's leg lying flat. A flange standing on edge is passed over. On a member with no flange lying flat (a column, say), the clamp goes in like any other part, on the face where you let go.

- A clamp that does not fit is said in words, both when you drop it and on its step in the timeline (marked in yellow: point at the step to read it):
  - A flange thicker than the clamp takes: "a PFL050 takes flanges up to 29/32"; this W14x145's bottom flange is 1.090" thick".
  - Jaws that reach in farther than the flange runs clear of the web, on a narrow channel or angle: "a 67SS-3/8's jaws reach 2-3/16" in from the flange's edge; this C6x8.2's bottom flange runs 1.720" clear of the web".
- A strut-to-beam clamp goes on the flange's edge the same way: the P2785's plate on top of the flange with its U-bolt past the edge, the B760's J-hook under the flange.
- A part you drop from the library is anchored to the beam, so it moves with it. In Insert Part, that is **Anchor to Part**.
- On anything that is not an Insert Frame member with flanges, a clamp goes in like any other part: on the face where you let go.

## Hanging a rod
- Drop a **Threaded Rod** from the Fasteners folder on a beam clamp (anywhere on it, or its rod hole's edge). It hangs straight down from the clamp's rod hole, at the clamp's rod size: a 3/8-16 rod from a 67SS-3/8, a 1/2-13 rod from a PFL050. From a wedge clamp it hangs past the flange's edge. No rod hangs from a strut-to-beam clamp.
- Drop a **Rod Coupling** on a threaded rod near one end. It goes on that end, centered on it (half over the rod), along the rod, at the rod's thread. It is the same maker's coupling where that maker makes one for the thread.
- Drop a Threaded Rod on a coupling and it goes on out of the coupling, on along the same line.
- A rod or coupling you found by its size in Search keeps that size. In [Insert Part](cmd:part.insert), **Fit to Hole** (on unless you turned it off) gives a rod placed on a clamp or coupling that part's rod size, and a coupling placed on a rod the rod's thread. To change a rod's length, double-click it in the timeline and set **Length**.

## Retainer straps and swivel nuts
- Drop a **Retainer Strap** on a beam clamp you have placed (anywhere on it). Its hole goes on the clamp's rod, its top against the underside of the clamp where the rod comes out, and it runs from the clamp across the flange toward the far edge. A hooked strap (P1654A, P1655A) has its hole in its tab, so the tab goes against the clamp and the strap runs below it.
- Its card says the clamps it goes with and, for the Unistrut and B312 straps, the flange width they are made for.
- Drop a **Swivel Nut** on a threaded rod near one end: it goes on that end, over the rod and flush with it, its chamfered top toward the end. Dropped on a beam clamp, it sits on the clamp's rod hole, its top up.
- Dropped anywhere else, a strap or swivel nut goes in like any other part, on the face where you let go, and the drop says where it goes, like "a P1656A goes on a beam clamp's rod: drop it on a placed clamp" (marked in yellow on its step in the timeline).

## Concrete inserts
- Drop an insert on a flat face, like the underside of a slab. It sits in the face with its slot in the face and its anchors going into the material, centered where you let go. To turn it, double-click it in the timeline and set **Rotation**.
- Drop a Threaded Rod on the insert and it hangs from the slot at the point along the insert where you let go, straight out of the slot. The card's **Rod** line says the rod goes on a channel nut in the slot (the Strut and Fittings folder has the nuts).

## Names, card and Bill of Materials
- Each part is named by its part number and what it is, like "PFL050 Flange Clamp, 9/16 clear rod hole", "B656-1/2 x 3/8 Reducing Rod Coupling, 1/2-13 to 3/8-16" or "B22-I-120 Continuous Concrete Insert, 120 long". An insert cut to a length the catalog does not print is named by its series, like "B22-I Continuous Concrete Insert, 30 long".
- The browser lists them in a Hangers and Supports folder under Bodies, beside the Hardware and Strut Fittings folders.
- The [Bill of Materials](cmd:bom) lists them under HANGERS AND SUPPORTS, after STRUT FITTINGS, with the maker in the Detail column and the weight the catalog prints. An insert cut to a length the catalog does not print is weighed between the printed lengths on either side. The rod is under HARDWARE and the beam under FRAMING.
- Click a part to see its card: the maker and material, its rod and the flanges it takes (a strut-to-beam clamp: the strut it holds and its bolts), its size, its set screw, the design load with the basis the catalog prints (like "700 lb (most allowed, safety factor 4)"), what it is listed by, the other maker's part number where the catalogs list one, and the catalog page. **Shape** says "Drawn from the catalog picture". The **Note** says in a sentence what the part is, then the sizes that were read off the maker's drawing or a listing, or worked out from the weight (the first three of each, and "and more" when there are others), and how close the model weighs to the printed weight.
- In Insert Part, **Material** lists the finishes the catalog prints for that part number. The Unistrut couplings come zinc plated or Unistrut Defender; the B-Line couplings zinc plated or 18-8 stainless. The B-Line inserts come Pre-galvanized, Hot-dip galvanized, Plain steel or Green epoxy, and the P3300 series Pre-galvanized or Hot-dip galvanized. The malleable iron clamps (PFL050, the PLF clamps, B3036L, B3033, B3034, P2894, P2896), the ductile iron P8000 and P8001 and the stainless 67SS come in that one material, so there is no Material choice for them. The B303 to B309, B321 and B441 come zinc plated or hot-dip galvanized; the P2785 to P2787 zinc, Defender or hot-dip galvanized, and the P2785 and P2786 green epoxy too; Unistrut's welded beam clamps and P2675 and P2676 zinc plated or green epoxy, the P2895 plain steel, Fig. 65 and 66 and the B351L zinc plated or plain; the P1272S, P1985S and P1986S beam clips zinc plated, green epoxy or hot-dip galvanized; the other steel clamps zinc plated. The Unistrut straps come zinc plated or green epoxy, the B-Line straps pre-galvanized, and the swivel nuts zinc plated.

## Not in the library yet
Searching for any of these by its part number names it and says why it is not in the library yet.
- B-Line's B3033-3/8 and B3033-1/2, B3034-1/2 and B3034-5/8, Unistrut's P2898-62, P2899-37 and PFL050T: drawn from their pictures, their solids weigh more than 25% off their printed weights, or their printed weights disagree with their sizes.
- B-Line's 68SS stainless C-type clamp: a bar of its printed sizes weighs 15 to 33% more than printed, so its legs are not settled.
- B-Line's 65XT and B3037Z: the catalog prints no weight for them. Unistrut's P1640: neither its plate's thickness nor its weight is printed. Unistrut's P2893: its drawing prints no size to read the rest against.
- B-Line's B444: its drawing's sides do not read at one scale against its printed sizes, so its height and walls cannot be read.
- The other strut-to-beam clamps (Unistrut's P2784, P2867, P2868, P2824 and others, B-Line's B441Z, B750, B751, B755, B761 and others): their pictures do not settle their shape or how they sit on the beam, or their solids miss their printed weights.
- Slip-on lock nuts, Buzz nuts, B-Line's B753 swivel nuts, rod stiffeners (P2485, P2486, SC228, Fig. 98) and the SC-UB: their sizes are not printed, or their solids miss their printed weights.
- Clevis and swing hangers, J-hooks, U-bolts, Kwik washers, hot rods and Rapid Rod hangers: these come in a later update.
- Unistrut's P3200 inserts: their printed weights run 12 to 14% over the channel they are drawn from.
- Short inserts (B22-I-3 to B52-I-8, P3349 to P3353): they are anchored by end caps and back plates that are not sized on the page.
- Other inserts (P3754, P3165, P3170, P3245, P3246, P3700, M24, B2500 to B2508): their anchors or bodies are drawn without every size.
- Insert end caps, joint covers, filler strips and insert nuts by themselves.
- The makers' threaded rod and fiberglass parts are not in the library. Use the Fasteners folder's Threaded Rod, cut to any length.

Searching for J-bolt clamps, clevis or swing hangers, J-hooks, rod stiffeners, slip-on nuts or spot inserts says they are not in the library yet.
