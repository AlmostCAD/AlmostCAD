// The JDCAD automation tools: one list shared by the MCP bridge (tool names, descriptions, input schemas) and the
// renderer (which implements each tool as a method of the same name, see api.js). Pure data, no imports.

export const SERVER_INSTRUCTIONS = `AlmostCAD is a CAD program for sheet metal, HVAC duct and structural steel work. These tools drive the copy of AlmostCAD open on this PC: everything you do appears live on screen, goes on the timeline and can be undone (undo tool or Ctrl+Z).

Conventions: lengths are inches unless an expression carries units ("50 mm", "2 ft", "1 1/2"); angles are degrees. The world is Z-up. Origin planes: XY = top/floor, XZ = front, YZ = right side. Sketch coordinates [u, v] are in the sketch plane (XY: u = X, v = Y; XZ: u = X, v = Z; YZ: u = Y, v = Z).

Workflow that works well:
1. get_state to see the timeline, bodies and parameters.
2. create_sketch on a plane or a planar face (rectangles, circles, lines... with driving dimensions). On a face, place points with {"world": [x, y, z]}; the result also gives the sketch plane (origin, u / v axes).
3. add_feature with a command id (extrude, revolve, fillet, sm.flange, fr.insert, duct.straight...). Call describe_command first when you are unsure of a command's input ids and options. Once the design has a body, every extrude, revolve, sweep, loft, box, cylinder and coil needs "op": "new" (a body of its own), "join", "cut" or "intersect" (left out, it is refused: the default would join it to a body it touches). The answer lists each body made or changed with its size, min / max corners and volume (bodies), a construction plane's origin and normal, an axis's point and direction. A cut that takes nothing off is refused (from a face, a positive distance runs out of the metal: cut with a negative distance). A hole given no flip is drilled into the metal (notes says when it was flipped). A cylinder's size is "dia" (its diameter). (0.113.0) Patterns and Mirror take "objects": "bodies" (default), "features" ("feats": step names, built again at each copy; "compute": "identical" or "adjust"), "faces" (every face of a boss, pocket or hole) or "comps" (component names); patterns take "suppress": true with "skip": the copies left out by number (the original is 1; "2.3" on a rectangular pattern). pattern.path: "path", "n", "d", "spacing" (extent / spacing), "start" (0..1), "orient" (identical / path). pipe: "path", "section" (circle / square / triangle), "size", "hollow", "wall", "distance" (0..1). sphere: "plane", "center", "dia"; torus: "d1", "d2", "position" (inside / center / outside). rib / web: "curves", "thick", "t", "depth" (next / distance). emboss: "profiles", "face", "depth", "mode" (emboss / deboss), "wrap" (wrap / project), "dx", "dy", "angle". thicken: "faces", "t", "dir" (one / symmetric), "flip", "op" (new / join / newComp). Construction: plane.tangent ("face", "angle", "ref"), plane.path ("path", "atType", "at" or "atLength"), plane.2edges ("a", "b"), axis.perpPoint ("face", "point"), point.vertex / point.2edges / point.center ("g") / point.edgePlane ("axis", "plane"); a construction point is then picked by its name (Point1).
4. snapshot (iso, front, top...) and get_body / measure to check the result, then fix with edit_feature, edit_sketch or set_parameter. display_settings switches the view's look (Graphics Preset Performance / Quality / Custom, the environment and the effects); snapshots are drawn in it. appearance sets finishes (Appearance: galvanized, powder coat, black oxide...) on bodies, components and faces — the look only; physical_material keeps what they are made of and weigh.
Every feature stays parametric and editable by hand afterwards. Put sizes you will change later in user parameters (set_parameter W = "24 in") and use them in expressions ("W / 2").
A feature that fails is taken off the timeline again and the call returns the error (keep_on_error keeps it): nothing was added, so do not undo after a failed call (that takes back the feature before it). edit_feature answers unlinked when a value you gave replaced a parameter the input followed. The tools refuse while the user is in the middle of something in AlmostCAD (a dialog, a sketch); the error says what to wait for.
Save (document action "save") or export only when the user asks for it. Several designs can be open at once, a tab each: every tool acts on the active one; document list / switch / close work the tabs.
Real parts: add_feature part.insert puts library hardware (hex cap screws, heavy hex structural bolts "5/8-11 x 2 A325 structural bolt" (ASME B18.2.6, ASTM F3125 A325 plain or hot-dip galvanized, A490 plain; 1/2 to 1-1/2 in), heavy hex nuts "3/4 heavy hex nut" (A563 DH, A194 2H), F436 hardened and beveled washers, hex cap screws, nuts, washers and rod also in plain steel ("plain"), socket head cap screws, nuts, washers, threaded rod, self-drilling and zip screws, blind rivets, ball bearings, pillow blocks, NEMA stepper motors), strut fittings by Unistrut and B-Line part numbers (channel nuts "P1008", "3/8 short spring nut"; square washers; splice, corner and tee plates; 90° angle fittings "P1026", "4-hole angle"; Unistrut angled fittings "45 degree fitting", "bend" or "apart"; Z and U fittings), hangers and supports by Unistrut and B-Line part numbers (beam clamps "PFL050", "67SS-1/2", "B303", "1/2 rod beam clamp", "wedge clamp"; strut-to-beam clamps "P2785", "strut to beam clamp"; retainer straps "P1656A", "B312-9", "retainer strap"; swivel nuts "P2679-6", "3/8 swivel nut"; rod couplings "HRCN050", "B655-3/8", "3/8 coupler nut", reducing "B656-1/2x3/8"; continuous concrete inserts "B22-I-120", "P3300 insert 4 ft") and data center equipment (19-inch rack cabinets by model: "AR3350 rack", "42U 600 x 1200 rack"; raised floor panels: "ConCore 1250 floor panel", "25% perforated floor tile") on round hole edges, hole walls, flat faces (with a point) or sketch points, or FREE: leave at out and the part goes in where x, y, z say (lengths, default 0 in: the origin) with its axis along the input along ("+Z" default, "-Z", "+X", "-X", "+Y", "-Y"); a free part rides on nothing (no anchor, no Fit to Hole), Move/Copy moves it like any body, and x / y / z / along are ignored when at is given. A rack cabinet stands on the face centred at the point (angle turns it); bill_of_materials lists equipment under EQUIPMENT, strut fittings under STRUT FITTINGS and hanger parts under HANGERS AND SUPPORTS, with the makers' printed weights. A strut fitting put on a face of an Insert Frame strut channel member (the slot face, back or a side) sits on that face's centre line at the point along the channel, its first leg or long side along the channel (dropped into the slot it goes on the slot face; a channel nut put on the slot face, back, a side or a rounded edge goes in the slot, under the lips); a finish not made for a part ("hot-dip" for a B-Line nut) leaves it out of find_part. A beam clamp put on a face or edge of an Insert Frame W, M, S, HP, C, MC, WT, MT, ST or L member goes on the edge of the flange (an angle's leg) nearest the point, at the point along the member, its jaws on the flange and its set screw down onto it (up from below where its jaw lies on top: the wedge clamps, P2898, P2899); a strut-to-beam clamp goes on the flange's edge the same way and no rod hangs from it; a retainer strap put on a placed beam clamp goes on that clamp's rod, under the clamp, running across the flange; a swivel nut put on a threaded rod goes on the rod's end nearest the point, on a beam clamp on its rod hole; the warnings say when the flange is thicker than the clamp takes or runs clear of the web less far than its jaws reach. Threaded rod put on a placed beam clamp hangs down from its rod hole, on a rod coupling it goes on out of the coupling, on a concrete insert it hangs from the slot at the point (fit: true takes the clamp's or coupling's rod size); a rod coupling put on a threaded rod goes on the rod's end nearest the point, half over the rod (fit: true takes the rod's thread); a concrete insert goes on a face (the underside of a slab or a form), its slot in the face and its anchors into the concrete, along the face's direction (angle turns it). inputs: part (plain words: "3/8-16 x 1 hex cap screw", "#10 x 3/4 self-drilling screw", "1/8 rivet 4-2", "6204 bearing"; find_part shows what the library has), at (the placements), fit (true: the screw size from the hole and the stock length or rivet grip from the material it goes through), and for cap screws headWasher / nut / nutWasher ("none", "sae", "uss" / "none", "hex", "jam") and lock; for a structural bolt headWasher "none" or "f436", nutWasher "none", "f436" or "bevel" (an F436 beveled washer for a tapered 1:6 flange: its slope lies on the flange) and nut "none" or "heavy" (a heavy hex nut; no lock washer). The nut side seats under what the bolt goes through (a beam's flange, not the whole beam), clear of a sloped flange; the warnings say when the flange slopes (use "bevel") or a web or its fillet is in the nut's way. offset moves the part and what is under its head along the hole (inches, out of the face); a stack's nut and its washer stay on the far face, and with fit the length grows by the offset. Every part is its own body; bill_of_materials counts them with the framing, duct and sheet metal. SOLID > INSERT > Parts Library is the same library as pictures a person drags onto a hole edge, a face or a sketch point: each drop is one part.insert feature (fit on for a screw or rivet dropped on a hole edge; a drop on the empty canvas is a free part on the ground, Z = 0, axis +Z; one on a curved face it cannot sit on is a free part where it was let go on that face), edited like any other. Insert Frame (fr.insert) takes a path (sketch lines or straight edges) or, left out, a FREE member: startX / startY / startZ (lengths, default 0 in), direction ("+X" default, "-X", "+Y", "-Y", "+Z", "-Z") and length (default 48 in); a level member lies with its section up along +Z, a standing one (+Z / -Z) with it up along +Y, and section, anchor, offsets, rot, mirror, extends and corners work on it as on a sketch line. Insert Frame (fr.insert) sections also include aluminum T-slot (1010, 1020, 1030, 1515, 1530, 1545, -S smooth) and strut channel (the Unistrut 1-5/8 channels P1000, P1100, P2000, P3000, P3300, P4000, P4100, P4400, P4520, P5000, P5500, their back-to-back pairs P1001, P1101, P2001, P3001, P3301, P4001, P4101, P4401, P4521, P5001, P5501, and B-Line B52; punched backs P1000T, P1000HS, P1000SL, P1000KO...).
McMaster-Carr parts: add_feature mcm.insert places a part the user downloaded from McMaster-Carr (its 3-D STEP file) the same way: inputs partNumber (the McMaster-Carr number, e.g. "91251A540": the newest STEP or zip with that number in its name in his Downloads folder is used) or file (the absolute path of the STEP or zip), description, at, flip, angle, offset, anchor; with at left out the part is free, at x / y / z (default the origin) with its axis along the input along (as part.insert's). The part goes into a hole the way it would in the shop (a screw's shank in, its head on top, into a counterbore or countersink; a pin flush; a nut or a bracket on the face). Never fetch anything from mcmaster.com yourself — McMaster-Carr's terms forbid automated access: when the file is not there, ask the user to open the part with the Open on McMaster-Carr button of Insert McMaster-Carr Part and download the 3-D STEP.
Shop checks: fab_check finds what the shop can't make as drawn (rules from published sources, the user's machines from Preferences > Shop Machines; until the press brake dies are entered the die is estimated at 8 x T). export fab_package writes the whole job folder — only when the user asks for it.
Exploded views: explode pulls the design apart (screws out of their holes, plates off the frame) without changing the model; get_state shows exploded_view.
Files from other CAD programs and meshes (0.113.0): add_feature insert.cad brings in a STEP, IGES or BREP file (inputs file = its absolute path, units = file / mm / cm / m / in / ft for IGES and BREP, assembly = keep a STEP assembly's parts as components with their names and placements, default true); insert.step the same for STEP only; insert.mesh brings in an STL, OBJ or 3MF as a mesh body (inputs file, units (mm default; a 3MF says its own: file), up z / y, x / y / z, center); mesh.convert makes closed mesh bodies solids of flat faces (inputs bodies, flat (angle, default 0.5 deg), close (fill holes of at most maxHole edges first), maxHole, keep). get_state lists mesh bodies with kind "mesh". document open takes these files too (a new design holding the file); export writes iges, brep, stl, 3mf and obj.
Build instructions: build_steps puts the exploded view in order as steps (what stays put first, then each piece closest first, screws with the plate they hold) that the user plays in the BUILD STEPS panel; export build_pdf prints them as 11 x 17 build sheets and build_html saves one web page with the 3D model — only when the user asks.
Fillets: add_feature fillet takes edges and r (Radius) — its Radius Type is type: "constant" (the default), "chord" (Chord Length: chord, the distance across the fillet from face to face) or "variable" (rStart and rEnd, the radius at the edge's start and end as find_geometry gives them, and points [{"position": 0..1 along the edge from its start, "radius": "3/8 in"}], at most 8). Picking one edge of edges that run smoothly into each other fillets the whole chain, and a variable radius runs from one end of the chain to the other; on an edge that goes all the way round (a hole's edge) rStart and rEnd must be the same. A fillet or chamfer that fails says how many edges cannot take it and why, and names them (edges that broke it: Body1 edges 3, 9 — find_geometry's numbers; failed_edges on a failed feature kept with keep_on_error): take those out or use a smaller size.
Surfaces (0.113.0): the SURFACE tab makes surface bodies (open shells: kind "surface" in get_state, measured by area, no volume) with add_feature: surf.extrude (profiles: sketch curves open or closed, edges or profiles; mode "one" / "two" / "symmetric", d1, d2, flip, dirRef: a plane, face, axis or edge to extrude along; op "new" / "newComp"; chain: a curve picks its whole chain, default true), surf.revolve (profiles, axis, mode "angle" / "full" / "symmetric" / "two", angle1, angle2, flip), surf.sweep (profiles, path, orientation "perpendicular" / "parallel"), surf.loft (sections: each sketch's curves one section, each body's edges one; rails: up to two; closed; ruled), surf.patch (boundary: a closed loop of edges or curves; continuity "connected" / "tangent" / "curvature" to the faces of the edges; op "new" / "newComp" / "stitch"), surf.ruled (edges, type2 "tangent" / "normal" / "direction", d, angle, dirRef, flip, alternate), surf.offset (faces of a surface or a solid, d, flip), surf.boundaryFill (tools: surfaces, bodies and planes; all: every closed cell, else cells picked in the dialog; removeTools; op "join" / "cut" / "intersect" / "new" / "newComp"), surf.trim (tool: a surface, body, face, plane or sketch curves; remove: faces of the surfaces on the side to take off - after the cut, the piece holding each pick goes), surf.untrim (faces, loop "all" / "outer" / "inner", extend), surf.extend (edges: open edges of a surface, d, extType "natural" / "tangent" / "perpendicular"), surf.stitch (bodies, tol, solid: closed all round it becomes a solid), surf.unstitch (pick: bodies and / or faces, each), surf.reverseNormal (bodies), surf.deleteFace (faces, heal: closed again, else the body is left open as a surface), surf.flat (body: flat, cylindrical and conical faces rolled out flat exactly as a new flat surface beside the model; plane, dx, dy; layout "cross" (default: every face folds up from the largest face, a tray's sides off its bottom with its corners cut) / "strip" (the faces roll round the corners in one band); export format flat_dxf with body = the flat surface writes its outline (layer CUT) and fold lines (BEND) as LINE / ARC / CIRCLE). thicken takes a surface's faces (sewn: one wall). splitbody / splitface take a face of a surface as the tool (the whole surface cuts); replaceface takes a surface face as the target. surface_analysis adds and shows the analyses.
Edges, threads and face edits (0.113.0): fillet also takes type "asymmetric" (d1, d2: the distance on each face; flip swaps them) and filletType "rule" (rule "all": faces = faces or bodies whose edges are all rounded; rule "between": faces and faces2, the edges where the two sets meet; ruleR the radius; topology "both", "rounds" (outside edges) or "fillets" (inside edges)). chamfer takes type "equal" (d), "two" (d and d2) or "angle" (d and angle). d (Distance 1) is always measured on the narrower of the edge's two faces (a plate's edge face, a tube's end, a disc's rim), and the angle from that face, however the body was made; flip puts d on the other face (asymmetric fillet: d1 the same way). A 37.5 deg weld bevel on a plate edge or a tube end is type "angle", angle 37.5 deg, d the thickness less the land, no flip. thread: faces (round faces, outside or a hole), modeled (true cuts it in, running out past a free end; false = cosmetic, drawn on the face with its note; drawings show either as thread lines with the note), full (false: length, offset), threadType "unified" / "metric" / "npt", size, designation ("1/4-20 UNC", "M10x1.5", "1/2-14 NPT"), class, hand "right" / "left". hole: tap "simple", "tapped" (thread rows as thread's; the drill is the tap drill; threadDepth, or fullTap with extent "all"; modeled) or "tapered" (a pipe thread); placement "face": face, ref1 and ref2 (straight edges) with offset1 and offset2 (the offsets given are kept; one left out is measured from where the face was picked). splitbody: bodies, tool (a plane, a face or sketch curves), extend. splitface: faces, tool, extend. scale: entities (bodies, components, sketches), point (default the origin; a vertex {"body", "vertex"}, a sketch point, a construction point or coordinates [x, y, z]), scaleType "uniform" (s) or "nonuniform" (sx, sy, sz). draft: plane (the fixed plane), faces, flip, side "one" / "two" (angle, angle2) / "symmetric", angle. offsetface: faces, d (positive grows the body). replaceface: faces, tangentChain, target (a plane or flat face).
Moving parts: add_feature move (Move/Copy) with inputs bodies and type: "free" (Free Move: pivot [x, y, z] — default the bodies' lowest corner — then dx / dy / dz along it and ax / ay / az degrees about it, X then Y then Z), "translate" (dx / dy / dz), "rotate" (axis + angle), "p2p" (from + to: a vertex, a round edge = its center, a sketch point or "point"), "p2pos" (from + px / py / pz: where that point goes); copy true makes a moved copy. Bodies anchored to a moved body move with it (and copies bring theirs). add_feature anchor (inputs bodies + to) anchors bodies to the body they ride on; anchor.release (bodies) stops it. Insert Part anchors its stack to the part it goes into unless anchor is false. get_state bodies show rides_on.
Components: a design can be split into components (a frame, a carriage, a motor mount), each with its own Origin, sketches and bodies, and components inside components. add_feature component.new makes one (inputs: type "empty" or "bodies", bodies, name, parent, activate); component.assign puts bodies in another one (inputs: bodies, component — a name or "top level"; where they sit does not change); operation "newComp" (New Component) on extrude, revolve, sweep, loft, box and cylinder makes the new body in a component of its own. The component tool activates one (new sketches and features go in the active component and the rest shows faded; "top level" goes back), grounds it (Move/Copy leaves a grounded component where it is), shows, hides, isolates, renames, deletes one with everything in it, makes one component holding the bodies given (new), or makes each body a component of its own (from_bodies). Move/Copy moves whole components with inputs object "components" + comps (component names): their bodies, sketches and Origin go along. Insert Part puts its hardware in the component of the part it goes into. get_state lists components and active_component; bodies show their component.
Shop floor: the shop tool shows the SHOP workspace — generic virtual machines (plasma, laser, shear, press brake, TDC, Pittsburgh, edger, beader, rolls, welding table, spot welder, pin spotter) that play what they do with the design's pieces: simulate a machine (its facts and checks come back: a bend sequence with back gauge, tons and what hits the ram; a cutting program's lengths, times and checks...), check a cutting program (toolpath: G-code text or a file), play a piece through the shop (flow). The user's machines come from Preferences > Shop Machines.
Takeoff: the takeoff tool shows the TAKEOFF workspace — a takeoff (the takeoff engine's reading of an HVAC drawing set) rebuilt in 3D item by item over its sheet, and checked as it lands (connections, the ceiling, duct lines crashing into each other, air flow, counts against the schedules). load a takeoff, put its sheet under it (sheet), play / step / all, problems lists what the checks found, add is how the engine hands over what it just read, csv writes the takeoff list. A takeoff is part of the design: every change is undoable. The takeoff JSON's plan points are feet, every point and distance an edit takes is inches; load plays by default, so call all before you trust problems or pieces.
Building: the building tool is the BUILDING workspace - it draws and edits a building (new starts Level 1 at 0'-0" and Level 2 at 10'-0"; add_level, add_grid, add_wall, add_door, add_window, add_floor, add_ceiling, add_roof, add_room, add_stair, edit, move, copy, delete, types, add_type: inches in and out, every change one undo step, every answer names the new ids, a refusal says the fix) and it reads an architect's model (IFC or Revit file: open with a path; state, counts, levels, list, element and rooms read drawn and opened elements alike); to_takeoff puts the rooms' real outlines, numbers and ceiling heights in the takeoff, and the building is the first model in the takeoff tool's models (Clash Check and Rated Walls see its walls); export_ifc writes the building as an IFC 4.3 file; picture (also snapshot with target building) is a PNG of it with its room, door, window and grid labels.
Part drawings (0.118.0): create_drawing makes a part's sheet (base, top, side, iso, parts list); drawing_layout lists it and lays it out - views added (base of some bodies or a component, projected, section through model points or a plane, detail), moved, scaled, labeled (the SCALE line under a label is its own switch), deleted, bodies a view leaves out, balloons, the title block (Drawn, Date, Scale, the logo) and free notes; drawing_dimensions dimensions it; drawing_symbols adds symbols, hole notes and auxiliary views (move or scale views with drawing_layout edit_view to make room).
Shop drawings: the drawing_sheet tool works the DRAWING workspace's shop-drawing sheets (36 x 48 and 42 x 30 sheets of the takeoff in plan). new_shop makes the sheets from the takeoff (load it, then takeoff action "all" first); read gives the sheet as data (views, pieces with their numbers, labels, tables); crop, plan_view, edit_view, table, renumber, set_number, set_title, add_sheet and delete change it; check is the Shop Drawing Check; export writes PDF or DXF. Names end in _paper (paper inches from the sheet's top-left corner, y down) or _plan (building inches, y up: the takeoff tool's inches). Every change is one undo step. Issuing a revision, the approved / checked / trades signatures, leakage classes and test pressure (the specification's) and the Changes table's reasons stay the person's.
Annotating the sheets: the drawing_annotate tool writes and drafts on them - moves, hides and words the duct labels, tags what has no label (tag_all), spot elevations, dimensions between the duct's lines and points (dim, quick_dim), notes, align, drafting (lines, shapes, regions, symbols on the paper or on a plan), revision clouds, and cloud_changes / issue_preview for the next revision. Ids come from drawing_sheet read. Same names: _paper (paper inches from the top-left corner, y down) and _plan (building inches, y up). Every change is one undo step. Issuing a set (issue) is the person's: it needs confirmed_by_person: true with the revision, date, description and initials they gave, and never prints a PDF.
Reading drawing sets: the almosttakeoff tool drives AlmostTakeoff, the drawing-set reader (a separate tool, listed beside these; it is not a method of this design). open a drawing set (a PDF on this PC), poll state until it is read, then to_check lists what is still to check and snapshot shows a sheet or a row; accept, reject and fix are your part of the review (marked AI, never over what the user checked: a value you fix stays to check until the user accepts it), and send puts a sheet's takeoff in TAKEOFF here (then use the takeoff tool).
Pictures (RENDER): scene_settings sets the design up as a picture — the environment that lights it (studio lights, a shop, outdoors, or a panorama the user attached), its brightness and turn, the background, the ground shadow, the camera's lens and exposure, the picture's aspect ratio — kept with the design, every change undoable; in_canvas_render path traces the view on the graphics card (start / stop / status), and while it is on capture_image saves its picture; capture_image saves the picture as a PNG or JPG (only when the user asks for one). appearance and physical_material work there too; display_settings stays DESIGN's view.
Lights, decals, renders and videos (0.113.0): scene_light places point, spot, area and directional lights; add_feature "decal" puts a picture (inputs image: a .png / .jpg path or a data URL, faces, at, w, h, u, v, rot, opacity, chain, flip) on a face; scene_settings' dof, focus_distance and f_stop give the path tracer depth of field; render_to_file renders the scene to the Render Gallery and saves it; storyboard builds ANIMATION's storyboards; publish_video saves a storyboard, a motion study or a turntable as MP4 or GIF (only when the user asks for a file).
Frame studies (SIMULATION, for frames): the simulation tool checks the frame members Insert Frame built. new_study, then state lists the members by name and the joints by position; add_support at joints (fixed, pinned, roller), add_force and add_spread_load, pin_ends for bolted ends, set_grade; solve gives each member's safety factor against yield and column buckling, its stress and how far it moves, and the least safety factor in words; show colours the frame in RESULTS. The study is kept with the design, every change undoable; inches and pounds. Insert Frame points a shape's depth out of the sketch's plane, so a W beam drawn on the XZ or YZ plane lies on its side: give fr.insert rot "90 deg" to stand it up (the results say when a member bends about its weak axis). It checks yielding and column buckling only, not a beam's sideways buckling, welds, bolts or connections: say so when you report a result.
Cutting (CUT): the cut tool nests the design's flat parts and writes the cutting tables' programs. add_parts (a sheet metal body = its flat pattern, a plate's face, a sketch profile, or a DXF path; quantity, material, thickness, rotation rule, priority), then nest (one nest per material and thickness; part_gap 0.25, edge_margin 0.125 by default), state for utilization and what was left over, program to read a sheet's G-code, write_programs / export_dxf to a folder, report / labels to a PDF. A part keeps its link to the design: after a design change a nest is out_of_date and must be nested again before programs are written.
Other studies (SIMULATION, c117s): new_study takes type (static, modal, thermal, thermal_stress, buckling, shape) and model (frame or solid). A solid study is set up on faces of solid bodies ({"body", "face"} references, as add_feature's: find_geometry lists them): add_support (fixed, pin, frictionless), add_force (direction normal or an axis), add_pressure, add_moment (in·lb about an axis), add_thermal (temperature, convection, heat, internal, radiation; °F, BTU/hr, film in BTU/hr·ft²·°F), set_grade, set_mesh, set_contact, add_preserve / add_obstacle / add_symmetry (shape), set_study; solve meshes it and solves locally (it can take a minute) and answers with the results; show, probe, compare, export_shape (an STL of the optimized shape), promote_mesh (the shape a mesh body of the design). Say what a study leaves out when you report it (linear, elastic; buckling loads are an upper bound; a shape is a guide for a redesign).
MESH tools (c120m): on mesh bodies, each one add_feature step: mesh.repair (inputs bodies, stitch, stitchTol (0 = automatic), intersections (remove crossing triangles), pieces + piecePct (remove pieces smaller than this percent of the biggest's area), holes + maxHole (0 = every hole), normals; the answer and the dialog report what it found), mesh.groups (Generate Face Groups: angle, minSize), mesh.remesh (mode uniform / adaptive, edge, iterations, keepBoundary, keepGroups, keepSharp), mesh.reduce (mode percent / count / tolerance with percent, count or tolerance, keepBoundary, keepGroups), mesh.planeCut (bodies, plane (a plane reference), offset, flip, cutType trim / split, fill, pins + pinDia + pinDepth + pinGap: dowel pin pockets in both halves of a split, the pins made as bodies), mesh.eraseFill (bodies: the mesh, points: [[x, y, z]] on it, select group / radius / triangle, radius, angle, fill), mesh.smooth (iterations, strength 0-1, keepBoundary, keepGroups), mesh.shell (thickness, direction inside / outside, hole_points: [[x, y, z]] drain holes, holeDia), mesh.close (Make Closed Mesh), mesh.reverse (Reverse Normal), mesh.separate, mesh.combine (two or more bodies). mesh.convert takes method faceted (default) or prismatic (true flat and round faces from the face groups; groupAngle). Section Analysis and Measure work on meshes. Big meshes (over 200,000 triangles) start with preview off.
Printing (PRINT): the print tool sets up and slices the design's parts for an FFF printer (millimeters). printer and material profiles (printers / materials list them; set_printer / set_material keep your own), settings (layer, firstLayer, walls, top, bottom, infill, pattern grid / gyroid / lines, adhesion skirt / brim / none, skirtDistance, skirtLoops, brimWidth, spacing, edge), add_parts (bodies), remove_parts, move_part (part, x, y mm, turn_z deg), orient (automatic: prefer support / height / balanced, or angles [x, y, z]), supports (on, type tree / bar, angle from upright, plate_only, density), arrange (spacing, edge, rotation_step, all plates), check, slice / estimate (time, filament mm and m, grams, cost, the G-code check: layers in order, loops closed, extrusion against the line's need, moves on the bed, travels retracted), split (Split for Bed: part, pins, pin_diameter, pin_depth, pin_clearance), export_gcode (path; Klipper: PRINT_START / PRINT_END from the printer profile) and export_3mf (path: a 3MF project with the plate's placement, orientation and settings).
Sheet metal hems and corners : add_feature sm.hem folds sheet edges back; hemType "flat", "open", "rolled", "teardrop", "rope" or "double" (the six), with length (not rolled), gap (open, teardrop, rope, double), angle (rolled, up to 300), radius (rolled, teardrop, rope), setback (double: how far short of its first fold the raw edge stops), position "edge" (Adjacent) or "tangent", flip, and miter true where two hems meet at a corner (without it hems that would overlap there are refused, naming both). add_feature sm.corner closes the corner where two flanges meet: edges (one edge of each flange, the first leads), alignment "symmetric" (Symmetric gap) or "overlap" (Overlap gap: the first flange runs over the other; overlap 0 is an open corner, 1 half-open; flipOverlap swaps them), gap, relief ("default" is the rule's corner relief, or "round", "square", "none" with reliefSize), extents ("align" or "perpendicular"), transition ("smooth", "line" or "trim"). flat_pattern names each hem fold and gives the rule's Hem Deduction when it has one.
Duct runs: one fitting per add_feature (duct.straight, duct.radiusElbow, duct.tee, duct.transition, duct.sqToRound, duct.roundStraight, duct.goreElbow, duct.reducer, duct.roundTee, duct.lateral, duct.tap, duct.endCap, duct.roundCap...; list_commands lists them all). Start the first at a point: conn {"point": [x, y, z]} (the centre of its inlet), dir (the way the air flows, "+X" ... "-Z") and its sizes (W and D, or dia). Connect every next one to an opening of the one before: conn {"body": "<the body name add_feature returned in bodies_created, e.g. Straight 1>", "end": "b"} - "b" is the outlet, "c" a tee's branch ("d" a cross's second), "open" the outlet when it is free. Its sizes and inlet connector follow the opening: give only what changes (L; W2 and D2 on a transition, dia on a square to round, dia2 on a reducer, the branch size on a tee: these never follow). Material, gauge and the other connectors start at the shop standard (24 ga galvanized) on every fitting. toward ("+X" ... "-Z", "up", "down") says which way an elbow turns or a branch leaves; roll (Turn / Rotate) does the same in the opening's own terms. Every duct result lists the fitting's openings (which way each faces, its width direction, size, centre, open or connected_to). A tap (duct.tap) sits on the main's face: conn {"body": "Straight 2", "face": {"normal": [0, -1, 0]}}. AlmostCAD refuses an opening that already has a fitting on it, a rect fitting on a round opening (or round on rect) and a new fitting with no conn. Body names have a space ("Elbow 1"); edit_feature and delete_features take the feature name ("Elbow1": feature.name in the result, made_by in get_body).
Machines that move: add_feature motion.axis makes bodies slide (linear) or turn (rotary) as one machine axis with travel limits and a home position. Its position is a parameter named after the axis (X, Y, Z, A...): set_parameter X = "12 in" moves it (held inside the travel), and other dimensions can follow it ("40 in - X"). An axis added later that rides on another (a carriage on a gantry) includes its bodies in the first axis's bodies; parts anchored to a body an axis moves move with it. get_state lists machine_axes; the user jogs them by hand in the Sliders panel.

References in add_feature / edit_feature inputs (selection inputs take one reference or a list):
- Plane: "XY" | "XZ" | "YZ" | {"plane": "Plane1"}            Axis: "X" | "Y" | "Z" | {"axis": "Axis1"}
- A component's origin (where the component is now): {"plane": "XY", "component": "Bracket"} | {"axis": "Z", "component": "Bracket"}
- Sketch profile (closed region): {"sketch": "Sketch1"} (the outer regions: a plate keeps its holes open) | {"sketch": "Sketch1", "region": 0} | {"sketch": "Sketch1", "region": "all"} | {"sketch": "Sketch1", "at": [u, v]}
- Sketch curve / point: {"sketch": "Sketch1", "curve": "l3"} | {"sketch": "Sketch1", "point": "p2"} (ids from create_sketch / get_sketch)
- Body: {"body": "Body1"} (name or id)
- Face: {"body": "Body1", "face": 4} | {"body": "Body1", "face": {"near": [x, y, z]}} (a point on the face, away from its edges) | {"body": "Body1", "face": {"normal": [0, 0, 1]}} (the planar face facing that way; when faces at different heights face that way it is refused with their centres: add "near", or "outermost": true) | {"face": {"type": "cylinder", "near": [...]}}
- Edge: {"body": "Body1", "edge": 7} | {"body": "Body1", "edge": {"near": [x, y, z]}} (a point on or within 2 in of the edge, nearer it than any other) | {"body": "Body1", "edges": {"parallel": [0, 0, 1]}} (every matching edge) | {"body": "Body1", "edges": {"on_face": {"normal": [0, 0, 1]}}}
- Vertex: {"body": "Body1", "vertex": {"near": [x, y, z]}} | {"body": "Body1", "vertex": 5} (find_geometry's index)       3D point: {"point": [x, y, z]}
- Sketch points for holes: {"sketch": "Sketch2", "points": ["h1", "h2"]}; "points": "all" is the sketch's own points (not rectangle corners, line ends or circle centres), and a hole keeps it as all (Hole's All Sketch Points, input allPoints): a point added to the sketch later gets its hole at the next rebuild; points named one by one turn it off
- Duct fitting opening: {"body": "Straight 1", "end": "b"} | {"body": "Straight 1", "end": "open"} (connect the next fitting there; the body name is the one add_feature returned)
Use find_geometry to list faces / edges with their indices, centers and normals. Face and edge indices can change when the model changes: look them up again after edits.`;

const ref = { description: 'A reference (see the server instructions): string like "XY", or an object such as {"body": "Body1", "face": {"near": [x, y, z]}}.' };
const point2 = { description: '[u, v] in sketch coordinates (numbers in inches or expression strings), {"world": [x, y, z]} (a model point projected onto the sketch plane, handy on faces), or the name / id of an existing point ("origin", "plate.p1", "p3").' };
const value = { description: 'Number (inches / degrees) or expression string ("6 in", "W/2", "45 deg").', anyOf: [{ type: 'number' }, { type: 'string' }] };

const sketchSpecProps = {
  geometry: {
    type: 'array',
    description: 'Sketch geometry, created in order. Each item has a "type" and an optional "id" (a name you choose, used by later items, constraints and dimensions). '
      + 'Types: point {at, fixed?}; line {from, to, construction?, length?}; rectangle {corner + size:[w,h] | from + to | center + size}; '
      + 'circle {center, radius | diameter}; arc {center, start, end (counter-clockwise from start to end; "clockwise": true the other way; the end must lie on the circle through the start) | center, radius, start_angle, end_angle}; '
      + 'polyline {points:[...], closed?}; polygon {center, sides, radius | diameter | across_flats, rotation?}; slot {from, to, width}; spline {points}; '
      + 'a midpoint line is line {midpoint, to} (the other end mirrored); ellipse {center, major_radius + minor_radius + angle? (of the major axis) | major_axis_end + minor_radius}; '
      + 'elliptical_arc {the ellipse\'s fields + start_angle, end_angle (degrees round it from the major axis, counter-clockwise)}; conic {start, end, shoulder, rho? (0.05-0.95, 0.5 default)}; '
      + 'control_spline {points (control points, degree 3), closed?}; text {text, at (single line: where it starts, bottom left of its frame; with align left / center / right and valign bottom / middle / top, that spot of its frame instead: center + middle puts its middle on at), height?, font?, bold?, italic?, angle?, spacing? (percent of the height), '
      + 'corner2? (a multi-line text: its frame\'s opposite corner; lines split on \\n) with align? valign? fit?}: its letters make closed profiles (holes in o, e, a right). '
      + 'Sizes given to rectangles, circles, arcs (radius), polygons and slots become driving dimensions (set "dimension": false to skip). '
      + 'Sub-names: rectangle <id>.bottom/.right/.top/.left and <id>.p1..p4 (p1 = start corner, counter-clockwise); circle <id>.center; arc <id>.center/.start/.end; '
      + 'line <id>.start/.end (a midpoint line also <id>.mid); polyline <id>.l0.. and <id>.p0..; polygon <id>.l0.., <id>.p0.., <id>.center; slot <id>.side1/.side2/.arc1/.arc2/.center1/.center2; '
      + 'ellipse / elliptical_arc <id>.center/.major/.minor (axis ends)/.major_axis/.minor_axis (construction lines), an arc also .start/.end; conic <id>.start/.end/.shoulder; control_spline <id>.p0..; '
      + 'text <id>.p1..p4 (frame corners) and <id>.bottom/.right/.top/.left (frame lines).',
    items: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['point', 'line', 'rectangle', 'circle', 'arc', 'polyline', 'polygon', 'slot', 'spline', 'ellipse', 'elliptical_arc', 'conic', 'control_spline', 'text'] },
        id: { type: 'string', description: 'Name for this geometry (e.g. "plate", "hole1").' },
        at: point2, from: point2, to: point2, center: point2, corner: point2, start: point2, end: point2,
        size: { type: 'array', items: value, description: '[width, height].' },
        radius: value, diameter: value, width: value, length: value, across_flats: value,
        start_angle: value, end_angle: value, rotation: value,
        sides: { type: 'integer' },
        points: { type: 'array', items: point2 },
        closed: { type: 'boolean' },
        construction: { type: 'boolean' },
        clockwise: { type: 'boolean', description: 'arc: run clockwise from start to end (default counter-clockwise).' },
        fixed: { type: 'boolean' },
        dimension: { type: 'boolean', description: 'Create driving dimensions from the given sizes (default true).' },
        midpoint: point2, major_axis_end: point2, shoulder: point2, corner2: point2,
        major_radius: value, minor_radius: value, angle: value, height: value,
        rho: { type: 'number', description: 'conic: 0.05 to 0.95 (0.5 a parabola; less is flatter, more is fuller).' },
        text: { type: 'string', description: 'text: the words (\\n starts a new line of a multi-line text); {Name} shows parameter Name\'s value (a text parameter\'s words) and follows it.' },
        font: { type: 'string', description: 'text: a font family ("Liberation Sans", carried, the default; "Shop Single Stroke", one-line letters for marking; or an installed TrueType family).' },
        bold: { type: 'boolean' }, italic: { type: 'boolean' },
        spacing: { type: 'number', description: 'text: character spacing, a percent of the height (default 0).' },
        align: { type: 'string', enum: ['left', 'center', 'right'] },
        valign: { type: 'string', enum: ['top', 'middle', 'bottom'] },
        fit: { type: 'boolean', description: 'multi-line text: shrink it to fit its frame (default true).' },
      },
      required: ['type'],
    },
  },
  constraints: {
    type: 'array',
    description: 'Geometric constraints: {type, a, b?, line?}. Types: coincident (point + point/curve), horizontal / vertical (a line, or two points), '
      + 'parallel, perpendicular, collinear (two lines), tangent (line/arc/circle/ellipse pairs; a conic or control_spline at an end it shares with a line or arc), equal (lines or circles/arcs), concentric (circles/arcs/ellipses), '
      + 'midpoint (a = point, b = line), symmetric (points a and b about "line"), fix (a = point).',
    items: { type: 'object', properties: { type: { type: 'string' }, a: { type: 'string' }, b: { type: 'string' }, line: { type: 'string' } }, required: ['type', 'a'] },
  },
  dimensions: {
    type: 'array',
    description: 'Driving dimensions: {a, b?, value, type?}. One line = its length; one circle = diameter, one arc = radius (type "radius" / "diameter" to choose); '
      + 'two points (or circle centers) = aligned distance, or type "horizontal" / "vertical"; point + line = perpendicular distance; '
      + 'one ellipse / elliptical arc = type "major_radius" or "minor_radius"; '
      + 'two parallel lines = distance between them; two other lines = angle (value in degrees); two lines less than 10 degrees out of parallel need type "distance" or "angle" (or the value with its unit). A line with type "horizontal" / "vertical" dimensions its run / rise. A point placed at an expression ("L - 1") is worked out once: dimension it to make it follow the parameter.',
    items: { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' }, value, type: { type: 'string', enum: ['auto', 'distance', 'horizontal', 'vertical', 'radius', 'diameter', 'angle', 'major_radius', 'minor_radius'] } }, required: ['a', 'value'] },
  },
  // (0.113.0)
  auto_constrain: {
    description: 'AutoConstrain after the geometry: true, or {tolerance (length, default 1/64 in), angle_tolerance (degrees, default 1), dimensions (true: also the dimensions that fully define the sketch), kinds (coincident, concentric, horizontalVertical, midpoint, tangent, perpendicular, parallel, equal; default all)}. The answer lists what it added.',
    anyOf: [{ type: 'boolean' }, { type: 'object', properties: { tolerance: value, angle_tolerance: value, dimensions: { type: 'boolean' }, kinds: { type: 'array', items: { type: 'string' } } } }],
  },
  explode_text: { type: 'array', items: { type: 'string' }, description: 'Texts (names or ids) to turn into lines and conic curves (Explode Text).' },
};

// (0.118.1 B9) every key a drawing_dimensions dims object takes (add's linear, ordinate, diameter and radius ones, a chain,
// an edit): a key spelled wrong inside one is refused by its path (argcheck.js), never dropped
const DIM_ITEM = Object.fromEntries(['view', 'type', 'a', 'b', 'at', 'origin', 'points', 'direction', 'side', 'offset', 'precision', 'text_position', 'text_leader', 'arrows', 'breaks', 'break_size', 'zero', 'size', 'qty', 'index'].map((k) => [k, {}]));

export const TOOLS = [
  // ------------------------------------------------------------------ look
  {
    name: 'get_state',
    description: 'Overview of the open AlmostCAD design: document name / file / unsaved state, documents (every design open, a tab each: id, name, file, unsaved_changes, active - the tools act on the active one; document switch shows another), workspace, the timeline (features in order with status), bodies (name; id when another body has the same name - a linked copy\'s or pattern copy\'s bodies keep their part\'s name: in a list of bodies the name is all of them (name_matched says how many), where one body is taken give the id or path ("<component>/<body>", as path shows it); kind, visible, size), sketches, parameters, drawings and the current selection. Call this first.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_feature',
    description: 'Everything about one timeline feature: its type, stored inputs, the parameters it owns (with expressions and values), its status / error message and the bodies it made or changed.',
    inputSchema: { type: 'object', properties: { feature: { type: 'string', description: 'Feature name (Extrude1) or id.' } }, required: ['feature'] },
  },
  {
    name: 'get_body',
    description: 'One body: kind (solid / sheet / frame / duct), volume, surface area, center of mass, bounding box, weight in steel, face and edge counts, and toolset data (sheet metal thickness and rule, steel section, duct fitting).',
    inputSchema: { type: 'object', properties: { body: { type: 'string', description: 'Body name (Body1) or id. A name more than one body has (a linked copy\'s or pattern copy\'s bodies keep their part\'s name) is refused here with each one\'s id and "<component>/<body>" path ("Plate 2:1/Body1"): give either (get_state lists them beside such a name). In a list of bodies (bodies: [...]) such a name is every body that has it.' } }, required: ['body'] },
  },
  {
    name: 'get_sketch',
    description: 'One sketch: plane, entities (points with coordinates, lines, circles, arcs, splines, ids), constraints, dimensions (parameter, expression, value), closed regions (index, area, centroid; use them as extrude profiles) and whether it solved.',
    inputSchema: { type: 'object', properties: { sketch: { type: 'string', description: 'Sketch name (Sketch1) or id.' } }, required: ['sketch'] },
  },
  {
    name: 'find_geometry',
    description: 'List the faces, edges or vertices of a body with their index, type and geometry (face: center, normal, area, radius; edge: start, end, midpoint, direction, length, radius) so you can reference them. Filter by distance to a point ("near"), by face normal, by edge direction, or by type (PLANE, CYLINDRE, LINE, CIRCLE...).',
    inputSchema: {
      type: 'object',
      properties: {
        body: { type: 'string' },
        kind: { type: 'string', enum: ['face', 'edge', 'vertex'] },
        near: { type: 'array', items: { type: 'number' }, description: '[x, y, z]: sort by distance to this point.' },
        normal: { type: 'array', items: { type: 'number' }, description: 'Faces whose normal points this way (within 1 degree).' },
        direction: { type: 'array', items: { type: 'number' }, description: 'Straight edges parallel to this direction.' },
        type: { type: 'string', description: 'Geometry type filter (PLANE, CYLINDRE, CONE, BSPLINE_SURFACE, LINE, CIRCLE, ...).' },
        limit: { type: 'integer', description: 'Maximum results (default 20).' },
      },
      required: ['body', 'kind'],
    },
  },
  {
    name: 'snapshot',
    description: 'A PNG picture of the model (or of the open drawing sheet, or of the building with target "building", the default while BUILDING is open: its view, fitted, with room, door, window and grid labels; mode "3d" or "plan" and level pick the view) so you can check your work. The user\'s own camera is restored afterwards. Views: iso, front, back, top, bottom, left, right, current.',
    inputSchema: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['iso', 'front', 'back', 'top', 'bottom', 'left', 'right', 'current'] },
        target: { type: 'string', enum: ['model', 'drawing', 'building'], description: 'model (default), the open drawing sheet, or the building (the default while BUILDING is open).' },
        mode: { type: 'string', enum: ['3d', 'plan'], description: 'building: 3d or a plan of a level (default what BUILDING shows).' },
        level: { type: 'string', description: 'building: the level\'s name for a plan.' },
        width: { type: 'integer', description: 'Pixels (default 1024, max 2048).' },
        height: { type: 'integer', description: 'Pixels (default 768).' },
        fit: { type: 'boolean', description: 'Zoom to fit the bodies (default true).' },
        bodies: { type: 'array', items: { type: 'string' }, description: 'Only show these bodies in the picture.' },
      },
    },
  },
  {
    name: 'list_commands',
    description: 'The modeling commands you can run with add_feature (id, label, tip, toolset), e.g. extrude, revolve, sweep, loft, hole, box, cylinder, fillet, chamfer, shell, combine, move, mirror, pattern.rect, pattern.circ, presspull, plane.offset, sheet metal sm.*, steel fr.*, duct fittings duct.*.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'describe_command',
    description: 'The inputs of a command\'s dialog (id, label, type, value or expression, dropdown options, what a selection accepts and whether it takes several). Give "command" for a new feature, or "feature" to see the edit dialog of an existing one with its current values. Derive and Insert Linked Design ask for a file before their dialog: they are refused here and in add_feature; use the component tool\'s "derive" / "insert_design" with a path.',
    inputSchema: { type: 'object', properties: { command: { type: 'string' }, feature: { type: 'string' } } },
  },
  // ------------------------------------------------------------------ model
  {
    name: 'create_sketch',
    description: 'Create a sketch on a plane or planar face in one call: geometry, constraints and driving dimensions. Returns the sketch name, the ids of what was created (your names -> ids) and its closed regions (profiles for extrude, revolve, sm.flange...).',
    inputSchema: {
      type: 'object',
      properties: {
        plane: { ...ref, description: '"XY" | "XZ" | "YZ" | {"plane": "Plane1"} | a planar face {"body": "Body1", "face": {...}}.' },
        name: { type: 'string' },
        ...sketchSpecProps,
      },
      required: ['plane', 'geometry'],
    },
  },
  {
    name: 'edit_sketch',
    description: 'Change an existing sketch: add geometry / constraints / dimensions (same format as create_sketch), delete entities (by name; a shape\'s own id, such as a slot "s", deletes all of it), or set dimension values (set_dimensions by the parameter or id the answer\'s all_dimensions lists). plane is Redefine Sketch Plane: the sketch moves onto another plane or planar face made before it in the timeline (same format as create_sketch\'s plane; its own undo step, done first), its curves keep their sketch coordinates, and the steps after it rebuild there - the way to mend a sketch whose face is gone (its status says so). The model rebuilds after the change.',
    inputSchema: {
      type: 'object',
      properties: {
        sketch: { type: 'string' },
        plane: { ...ref, description: 'Redefine Sketch Plane: "XY" | "XZ" | "YZ" | {"plane": "Plane1"} | a planar face {"body": "Body1", "face": {...}}, made before the sketch in the timeline.' },
        ...sketchSpecProps,
        delete: { type: 'array', items: { type: 'string' }, description: 'Entity ids or names to delete (with their constraints and dimensions).' },
        set_dimensions: { type: 'array', items: { type: 'object', properties: { dimension: { type: 'string', description: 'Dimension id (d3), or its parameter name.' }, value }, required: ['dimension', 'value'] } },
      },
      required: ['sketch'],
    },
  },
  {
    name: 'add_feature',
    description: 'Run a modeling command the way a user would: open its dialog, fill the inputs, press OK. "inputs" maps input ids (or labels) to values: references for selections (one or a list), expressions for values ("2 in", "d1 * 2"), option values for dropdowns, true/false for checkboxes. Inputs left out keep their defaults, except "op" once the design has a body (new, join, cut or intersect: say which). Returns the new feature, its status, the bodies it made or changed (bodies: size, min, max, volume_in3), a construction plane\'s origin and normal or an axis\'s point and direction, and notes. A cut that removes nothing is refused (nothing is added, nothing to undo). Use describe_command to learn a command\'s input ids.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Command id, e.g. "extrude".' },
        inputs: { type: 'object', additionalProperties: true },
        name: { type: 'string', description: 'Optional feature name.' },
        keep_on_error: { type: 'boolean', description: 'Keep the feature on the timeline even when it fails (default false: it is removed and the error returned).' },
      },
      required: ['command'],
    },
  },
  {
    name: 'edit_feature',
    description: 'Open a feature\'s edit dialog, change the given inputs (same format as add_feature) and press OK. Unlisted inputs keep their current values.',
    inputSchema: { type: 'object', properties: { feature: { type: 'string' }, inputs: { type: 'object', additionalProperties: true }, keep_on_error: { type: 'boolean', description: 'Keep the change even when the feature then fails (default false: the edit is undone).' } }, required: ['feature', 'inputs'] },
  },
  {
    name: 'delete_features',
    description: 'Delete timeline features (and the parameters they own). Features that used them will show errors; the result lists them.',
    inputSchema: { type: 'object', properties: { features: { type: 'array', items: { type: 'string' } } }, required: ['features'] },
  },
  {
    name: 'suppress_features',
    description: 'Suppress (or unsuppress) timeline features.',
    inputSchema: { type: 'object', properties: { features: { type: 'array', items: { type: 'string' } }, suppressed: { type: 'boolean' } }, required: ['features', 'suppressed'] },
  },
  {
    name: 'rename',
    description: 'Rename a feature, a body or the design. A body also takes part_number (its Part Number, as body Properties sets it; "" clears it): bodies with the same part number and material are one row of the drawing parts list (with a PART NUMBER column) and the bill of materials (its CSV has a Part number column); give name, part_number or both. Without one, identical bodies whose names differ only by " (2)", " (3)"... share a row anyway. Body names stay unique.',
    inputSchema: { type: 'object', properties: { feature: { type: 'string' }, body: { type: 'string' }, document: { type: 'boolean' }, name: { type: 'string' }, part_number: { type: 'string', description: 'A body\'s Part Number (with body only); "" clears it.' } } },
  },
  {
    name: 'set_parameter',
    description: 'Set a parameter\'s expression. Model parameters (d1, d2...) belong to dimensions and features; any other name creates or updates a user parameter that expressions can use. The model rebuilds.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' }, expression: { type: 'string' }, comment: { type: 'string' },
        kind: { type: 'string', enum: ['length', 'angle', 'count', 'scalar'], description: 'For a new user parameter (default length).' },
      },
      required: ['name', 'expression'],
    },
  },
  {
    name: 'delete_parameter',
    description: 'Delete a user parameter (refused while an expression uses it).',
    inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
  },
  {
    name: 'set_timeline_marker',
    description: 'Roll the timeline marker: after a feature, to a position (0 = before everything), or to the end.',
    inputSchema: { type: 'object', properties: { after: { type: 'string' }, position: { type: 'integer' }, end: { type: 'boolean' } } },
  },
  {
    name: 'undo',
    description: 'Undo the last change(s), like Ctrl+Z.',
    inputSchema: { type: 'object', properties: { steps: { type: 'integer' } } },
  },
  {
    name: 'redo',
    description: 'Redo the change(s) undone last, like Ctrl+Y.',
    inputSchema: { type: 'object', properties: { steps: { type: 'integer' } } },
  },
  {
    name: 'measure',
    description: 'Measure one item (face area, edge length, body volume) or the minimum distance between two (with the closest points, axis deltas and the angle between faces / edges). Items are references, or {"point": [x, y, z]}.',
    inputSchema: { type: 'object', properties: { a: ref, b: ref }, required: ['a'] },
  },
  {
    name: 'flat_pattern',
    description: 'Unfold a sheet metal body: blank size, bends (angle, radius, direction, the hem and fold a hem\'s bend belongs to, bend allowance), the rule\'s hem deduction, cut-outs and warnings.',
    inputSchema: { type: 'object', properties: { body: { type: 'string' } }, required: ['body'] },
  },
  {
    name: 'cut_list',
    description: 'The steel cut list of the design: items with section, length, end cuts, quantity and weight.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'bill_of_materials',
    description: 'Everything the design is made of, counted: framing (cut list items), duct fittings, sheet metal parts (gauge, flat size), library hardware (identical screws, nuts, washers... together) and other bodies, with quantities and weights in pounds.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'fab_check',
    description: 'Check the design against the shop, like the Fab Check window: flanges too short for the press brake die, holes too close to a bend or an edge, holes too small for the cutting process, missing bend reliefs, tight bend radii, bolts too short or too long, thread in tapped holes, AISC bolt edge distance and spacing, parts that run into each other, frame members longer than stock and — once the user entered them in Preferences > Shop Machines — blanks too big for the plasma table, bends too long or too heavy for the press brake, blanks the shear cannot take. Returns every finding with its severity, the parts, what to fix and where.',
    inputSchema: { type: 'object', properties: { interference: { type: 'boolean', description: 'Also look for parts that overlap (default true).' } } },
  },
  {
    name: 'find_part',
    description: 'Search the parts library (hardware, bearings, motors, strut fittings and channel nuts, beam clamps, rod couplings, concrete inserts, rack cabinets, raised floor panels) in plain words ("1/2-13 x 2 grade 8 bolt", "5/16 lock washer", "UCP205 pillow block", "P1026", "3/8 spring nut", "b-line splice plate", "beam clamp 3/4 flange", "1/2 coupler nut", "B22-I-120", "48U rack", "perforated floor tile"). Returns the best matches with their standard and key sizes; pass a match\'s "part" text as the part input of add_feature part.insert. A part number the library does not have yet is named with the reason.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'integer', description: 'Maximum matches (default 8, max 30).' } }, required: ['query'] },
  },
  {
    name: 'set_visibility',
    description: 'Show or hide bodies, sketches and construction planes / axes.',
    inputSchema: { type: 'object', properties: { bodies: { type: 'array', items: { type: 'string' }, description: 'Body names, or ["all"].' }, sketches: { type: 'array', items: { type: 'string' }, description: 'Sketch names, or ["all"].' }, construction: { type: 'array', items: { type: 'string' }, description: 'Construction plane / axis names (Plane1, Axis1), or ["all"].' }, visible: { type: 'boolean' } }, required: ['visible'] },
  },
  {
    name: 'physical_material',
    description: 'What bodies are made of (Physical Material): their colour on screen, their weight and the MATERIAL in the bill of materials, drawing parts lists and build sheets. action "set" (default): bodies (names, or ["all"]) and material (a name or id from the list, e.g. "Aluminum 6061-T6", "Steel 1018, cold rolled", "Acetal (Delrin)"; "none" takes it off), one undo step; "list": the shop\'s materials with their density.',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['set', 'list'] }, bodies: { type: 'array', items: { type: 'string' }, description: 'Body names, or ["all"].' }, material: { type: 'string', description: 'A material name or id, or "none".' } } },
  },
  {
    name: 'appearance',
    description: 'How bodies, components and faces look (Appearance): finishes such as galvanized, #4 stainless, black oxide, gloss powder coat. The look only: what a body is made of, its weight and the parts list stay with physical_material (a body shows its material\'s finish until an appearance is set on it, its component or the top level; a face\'s own comes first). action "list" (default): in_this_design (what the design shows and keeps, with how many bodies and faces show each), the AlmostCAD library by folder (search: words narrow it), my_appearances (the user\'s own, files in Documents\\AlmostCAD\\My Appearances) and favorites. "get": bodies / components / faces and where each one\'s appearance comes from. "set": appearance (a name or id) onto bodies (names, or ["all"]), components (names), faces ([{"body", "face"}] as add_feature takes them) and / or top_level: true; keep (default true) leaves appearances set inside them, false takes those off (Remove). "remove": Remove Appearance Override on those. "edit": the design\'s copy of an appearance (the library\'s stays): name, color ("#rrggbb" or "r, g, b"), roughness, metallic, top_coat, top_coat_roughness, transparency, refraction (1 to 2.5), self_illumination (0 to 1), type (metal, opaque, transparent, layered). "replace": everything showing appearance shows with instead. "duplicate", "delete" (one nothing uses), "unassign_delete", "delete_unused", "favorite" (on: false takes it out), "copy_to_my_appearances". Each change is one undo step.',
    inputSchema: { type: 'object', properties: {
      action: { type: 'string', enum: ['list', 'get', 'set', 'remove', 'edit', 'replace', 'duplicate', 'delete', 'unassign_delete', 'delete_unused', 'favorite', 'copy_to_my_appearances'] },
      appearance: { type: 'string', description: 'An appearance name or id (list shows them).' }, with: { type: 'string', description: 'replace: the appearance to show instead.' },
      search: { type: 'string', description: 'list: words the library\'s names must have.' },
      bodies: { type: 'array', items: { type: 'string' }, description: 'Body names, or ["all"].' }, components: { type: 'array', items: { type: 'string' }, description: 'Component names.' },
      faces: { type: 'array', items: { type: 'object' }, description: '[{"body": "<name>", "face": <index or {"near": [x, y, z]}>}]' }, top_level: { type: 'boolean' },
      keep: { type: 'boolean', description: 'set: keep the appearances set inside the targets (default true).' }, on: { type: 'boolean', description: 'favorite: false takes it out.' },
      name: { type: 'string' }, color: { type: 'string' }, roughness: { type: 'number' }, metallic: { type: 'number' }, top_coat: { type: 'number' }, top_coat_roughness: { type: 'number' },
      transparency: { type: 'number' }, refraction: { type: 'number' }, self_illumination: { type: 'number' }, type: { type: 'string', enum: ['metal', 'opaque', 'transparent', 'layered'] },
    } },
  },
  {
    name: 'motion',
    description: 'Motion studies (MOTION > Motion Study): a named list of steps that move machine axes (or user parameters) one after another, scrubbed with one slider in the Sliders panel and played in its seconds. Axes whose position is an expression of another (a slide that follows a handle angle, set with set_parameter) move along. action "list" (default); "set" makes or replaces one by name: seconds and steps [{axis (machine axis name or letter, or a user parameter), from, to (values or expressions in its units, e.g. "0 in", "3.5 in", "95 deg"), time (its part of the time, percent), with_previous (runs with the step before)}]; "delete"; "move" to at (percent along it); "play" (waits until it has played). Each set, delete, move and play is one undo step.',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'set', 'delete', 'move', 'play'] }, name: { type: 'string' }, seconds: { type: 'number' }, steps: { type: 'array', items: { type: 'object', properties: { axis: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, time: { type: 'number' }, with_previous: { type: 'boolean' } }, required: ['axis', 'from', 'to'] } }, at: { type: 'number', description: 'Percent along the study (move).' } } },
  },
  {
    name: 'crash_check',
    description: 'Crash Check: run a motion study through its positions (61 by default) and report the parts that run into each other while they move: which two, from when to when (percent of the study), the worst overlap (in³) and where. Parts that only touch (a pin in its bore) are not crashes; parts that overlap but never move against each other are listed apart (FAB CHECK\'s). The design moves while it runs and is put back after; nothing to undo. If the geometry engine stops on a pair (it ran out of room), the check starts over in a new engine without that pair and lists it under not_worked_out [{parts}]: check those by eye.',
    inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'The motion study (the first one when left out).' }, positions: { type: 'integer', description: 'How many places to check, 3 to 400 (default 61).' } } },
  },
  {
    name: 'drawing_dimensions',
    description: 'Dimensions on a drawing sheet, anchored to model edges so they follow design changes. action "auto" (default): a made part\'s shop dimensions on the sheet\'s model views (or views [labels]): overall sizes once across the views, each hole size once with its count ("2X Ø13/32"), hole positions from the left and bottom edges (more holes in a row than three: a chain, each to the next), round ends to their centre with an R (overall, holes, positions: false leaves one out); run again, it replaces the dimensions it made before (ones added by hand stay). "add": dims [{view, type "linear", a, b, direction (horizontal | vertical | aligned), side (below | above | left | right: a horizontal one goes below or above, a vertical one left or right), offset (paper inches out from what it measures: its two points and the view\'s lines between them, not the whole view; none given: the first row from 0.5 in out, every 3/8 in, clear of the other dimensions), precision, text_position, text_leader, arrows, breaks, break_size (as edit)} | {view, type "ordinate", origin (model point: its 0 - a corner, edge, hole centre or centerline it snaps to, or any model point, kept as a fixed point: the answer\'s origin_free lists those dimensions by their list indexes), points [model points], direction (horizontal: each point\'s distance across from the origin, words in a row above or below; vertical: up and down, words in a row left or right), side, offset (paper inches out from the points and the view\'s lines between them, default 0.5), zero (false: no 0 at the origin), breaks} | {view, type "diameter" | "radius", at (model point at the centre), size (which of the circles there: the diameter or radius, e.g. "1/2 in"; else a diameter takes the hole, a radius the round end), qty, precision}]; a and b are model points [x, y, z] in inches at a corner, an end or the middle of an edge (a straight edge or an arc), a hole centre, or a point on a centerline (the axis of a round post, pipe or hole seen from the side; a centerline drawn on the view), or {centerline: [x, y, z]}: any model point on a round post, pipe, hole or lifting eye\'s hole (on its surface or axis) - the dimension stands on its axis (seen from the side) or its centre (seen end on), and with no direction given slides along the axis level with the other end. Every end follows design changes (an axis end keeps its part of the round face\'s length). a part\'s own drawing shows it as made: its points may be given as made, or where the part stands now (a lever a machine axis turned), taken back through its move. A dim\'s precision (its Linear Precision, as "1/32") is the drawing\'s unless it gives its own (a hole size reads to 1/64 unless given). Dims that cannot be placed are skipped and listed under not_added [{index, why}]; add fails only when none could be placed. "chain" (0.118.0): dims [{view, points [model points in order along the row, 2 or more], direction (horizontal | vertical | aligned), side, offset, precision, arrows, text_position, breaks}]: one linear dimension a gap, the whole chain on one row (offset: paper inches out from what it measures, as add; none: the first row clear of the other dimensions); where a link\'s arrows do not fit between its lines, the links meet at dots and arrows stand only at the chain\'s two ends (any chain of linear dimensions on one row draws so); the ordinate words of one row that crowd each other are spread with jogs. "list": each dimension with its index, text and precision (precision_from "document" or "dimension"; orphaned: true when the edge it was on is gone; a linear one also its side, offset in paper inches, text_position, arrows, where its arrows and words are drawn (words_drawn: between, above, leader, past_start or past_end; words_at: paper inches) and what its ends stand on; an ordinate its direction and words_at; breaks when it has them; hidden_with_body: true when its body is hidden in that view - kept, not drawn, back when the body is shown), and the drawing\'s document_settings; "edit": dims [{index (from list), offset (paper inches out from what it measures), side, direction, text_position ("auto": between the extension lines when the words fit - the arrows flip outside when only the words fit -, else past an end or over the line clear of the other dimensions; "center"; "start" / "end": past that end; "above": over the line with a short leader; "leader": off the line on a leader, text_leader [x, y] paper inches from the middle of the dimension line to the words, x right, y down; or a number along its line, 0 its start, 1 its end, under 0 or over 1 past that end), arrows ("auto", "inside", "outside": outside the extension lines, the words staying between them), breaks ("auto": a gap break_size wide where other lines or words cross its extension lines, dimension line or leader, following them; "none"; or [{line "extension" | "dimension" | "leader", index (an extension line: 1 or 2), from, to (0 to 1 along it)}]), break_size (paper inches, default 0.125)}] (offset, side, direction, text_position and arrows on linear dimensions, breaks on linear, angular, arc length and ordinate ones; one undo step); "clear" (views or all). '
      + 'Precision: "settings" sets the drawing\'s Document Settings, linear_precision (1/2 .. 1/128, as "1/16") and angular_precision (decimal places of a degree 0 .. 8, or as the dialog shows them "0", "0.1", "0.12" ...); every dimension without a precision of its own follows (without either it reports them). "precision" gives dimensions their own (the dimension dialog\'s Linear / Angular Precision): dims [indexes from list] or views or all, linear_precision for lengths, diameters and radii, angular_precision for angles. "restore" (right-click > Restore) puts dims [indexes] or views or all back on the Document Settings. Each change is one undo step.',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['auto', 'add', 'chain', 'edit', 'list', 'clear', 'settings', 'precision', 'restore'] }, drawing: { type: 'string', description: 'A drawing\'s name, or a sheet\'s (a part\'s sheet is found by the name create_drawing gave it).' }, sheet: { type: 'integer' }, views: { type: 'array', items: { type: 'string' } }, overall: { type: 'boolean' }, holes: { type: 'boolean' }, positions: { type: 'boolean' }, dims: { type: 'array', items: { anyOf: [{ type: 'object', properties: DIM_ITEM }, { type: 'integer' }] }, description: 'add: the dimensions to add (objects); chain: the chains (objects); edit: {index, offset, side, direction, text_position, text_leader, arrows, breaks, break_size} objects; precision / restore: indexes from list. A key no dimension takes is refused (dims[0].bogus).' }, linear_precision: { type: 'string', description: 'settings / precision: 1/2, 1/4, 1/8, 1/16, 1/32, 1/64 or 1/128.' }, angular_precision: { type: 'string', description: 'settings / precision: decimal places of a degree, 0 to 8 ("0", "0.1", "0.12" ...).' } } },
  },
  {
    name: 'drawing_sheet',
    description: 'The DRAWING workspace\'s shop-drawing sheets (the takeoff in plan on big sheets, like the New Shop Drawing and Duct Plan View commands): make them, read them, crop and set up a duct plan, add tables, number the pieces, check the sheet, export it. Needs a takeoff (the takeoff tool: load it, then action "all" so every item is read); read says how many items are read while it is still playing in. '
      + 'UNITS: names end in _paper (paper inches from the sheet\'s top-left corner, y DOWN: at_paper, size_paper) or _plan (building inches, y UP, the takeoff tool\'s inches: box_plan, crop_plan, at_plan). Scales are text like 1/4" = 1\'-0" (also 1/8", 3/16", 3/8", 1/2"; 1:48 works) and are answered as text and as scale_number (paper inches per building inch, 1/48 for 1/4"). '
      + 'IDS come from read, never list positions: sheet = its id, its name (or drawing number) or its 1-based number; view = its id, its label or its 1-based place; pieces are shop pieces ("<id>@0": a long straight is cut into several), whose run / kind / mid join them to the takeoff tool; labels are "pl~<view>~<label>", dimensions d..., tables t..., notes n..., drafting k..., clouds rc.... drawing and sheet pick where to work (default: the drawing and sheet that are open); the DRAWING workspace comes forward. '
      + 'ACTIONS. "read" (default): the drawing, its sheets and, for the sheet, its views (type, scale, at_paper, crop_plan, shows_plan, whole_plan, background, detail, labels_on, hidden_labels, hangers, error; a section view - type ductsection - its section, cuts and heights), the pieces its plans show (run, kind, size, length_in, top_in, bottom_in, number, at_plan), labels, dims, drafts, notes, tables, clouds; each list is paged (offset, limit up to 100, default 25) with next_offset for the lists that go on, and lists: ["pieces", ...] asks for some only. '
      + '"new_shop": the shop drawing of the takeoff: layout "bottom" (36 x 48, strip along the bottom, default) or "side" (42 x 30), scale (default 1/4" = 1\'-0"), split (as many sheets as the job takes, default true), background ("sheet" the takeoff\'s own sheet, "back", "none"), project, title, job_number, dwg_no (SD-101: the next sheets count on), drawn, label (the plan\'s title); refused with no takeoff or while it is not all read. '
      + '"add_sheet": a new empty sheet (name, title, dwg_no) at the end. "set_title": the sheet\'s title block fields (title, dwg_no, project, job_number, drawn, date) and name; approvals, signatures, trades, revisions and notes are the person\'s. '
      + '"plan_view": the takeoff in plan on the sheet (scale, at_paper, label, optional box_plan to crop it at once). "edit_view": a duct plan\'s settings (view): detail "coarse" (single line) | "medium" | "fine" (with liner), background, groups (of the background: wall, door, window, fixture, other, grid, room, text, dim), match_lines, labels (on / off), show_hidden_labels, scale, hangers ("off" | "on" | "lengths": the takeoff\'s hangers drawn on the plan, with each rod\'s length; they are laid out first with the takeoff tool, action layout_hangers); changed: false when nothing differs. '
      + '"section" (0.92.0): a section through the takeoff, cut along a line on a duct plan (view: the plan; Section View on a duct plan): a_plan and b_plan, the line\'s ends ([x, y] building inches, y up, a foot apart at least); look "north" | "south" | "east" | "west" (the way it looks, across the line) or "left" | "right" of a_plan to b_plan (default left); depth_in (how far past the cut it looks, 12 to 1200, default 120); scale (default the plan\'s); at_paper (its middle; default a free spot); letter (default the next free); label (default SECTION A-A); hangers "on" (default) | "off"; labels (the words: each cut straight duct\'s size and B= bottom, CEILING and STRUCTURE with their heights; default true). The cut line goes on the plan with its letter, its arrows the way it looks. The answer\'s view has section (letter, a_plan, b_plan, looks, look_plan, depth_in, hangers, labels_on), cuts (each straight duct the line cuts: run, size, top_in, bottom_in, at_section_in along the section from its left end; a fitting it cuts is drawn but not listed) and heights (ceiling_in, null with no ceiling; structure_in). edit_view on a section view (view: its id): depth_in, look_other_way (true turns it), scale, hangers ("on" / "off"), labels, letter. delete (ids) takes it away; deleting its plan takes it too (with_dependents). '
      + '"crop": box_plan [x0, y0, x1, y1] in plan inches: the view then shows that part (the plan stays where it is on the paper); whole: true shows the whole takeoff again. The answer lists the pieces inside and which pieces now join or leave a sheet\'s numbering (a crop changes which sheet a piece is numbered on: renumber numbers them in order again). Refused for a box that runs backwards, is under 0.2 paper inch or holds no duct, and for a view that is not a duct plan. '
      + '"table": kind "construction" (a row a duct system with SMACNA\'s pressure and seal classes; rows replaces them; leakage classes and test pressure come only from the specification: rows carrying them need from_spec true, which is for values the person gave you), "legend", "pieces" (this sheet\'s numbered pieces; per_column), "changes" (one a sheet) or "hangers" (0.91.0, the HANGER SCHEDULE: a row a size and kind of hanger from the takeoff\'s hangers, laid out first); at_paper (default: a free spot), title, note. '
      + '"renumber": 1, 2, 3... in air-flow order again on this sheet, or every sheet with all: true. "set_number": piece, number (a number already on the sheet is refused unless allow_duplicate). '
      + '"check": the Shop Drawing Check\'s problems (key, kind, severity, text, sheet, at_plan, fix) paged, sheet filters, with counts and the checks that passed; it does not fix anything. '
      + '"delete": ids (views, dimensions, notes, tables, drafting, clouds; a duct label id hides that label, edit_view show_hidden_labels brings it back); refused for a view others depend on (child views, dimensions and notes on it) unless with_dependents: true, for pinned drafting, and for a sheet with anything on it (remove_sheet: true takes an empty sheet away). '
      + '"export": pdf (every sheet) or dxf (one sheet) to path, as export_drawing. '
      + '"read_spec" (0.90.0, Read Spec): path, the absolute path of the job\'s spec PDF (its Division 23 duct sections or the whole project manual); AlmostCAD reads it as AlmostPDF\'s open does and lists what it says a shop drawing carries: findings [{id, kind, what, value, to, ticked, conflict, already, left_out, places, page, page_label, spec_words}] (each system\'s pressure, seal and leakage classes, the classes by pressure range, the leakage tests, the lightest gauge, a gauge by width, the longest flex, where volume dampers go, the hanger spacing), found_not_read (words naming these that it could not read into a value), table_after (the construction table as accept_spec would leave it) and note_under_table. A plain search of the spec\'s words, no AI; the values are the job\'s, so tell the person what you accept. '
      + '"accept_spec": what read_spec found and is ticked, into the takeoff\'s standards and every construction table: findings [{id, on, to}] ticks or unticks one and says where it goes (to: one of its places - "row:<DUCT SYSTEM>", "sys:SA" every supply row, "all", "job" the job\'s standards, "" left out); note: the words under the construction table (default: the tests ticked, in words). A conflict (two values for one cell) waits until one is ticked. "spec": what the job holds from its spec. '
      + 'Every write is one undo step (the undo tool takes it back); a refused call changes nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['read', 'new_shop', 'add_sheet', 'set_title', 'plan_view', 'section', 'edit_view', 'crop', 'table', 'renumber', 'set_number', 'check', 'delete', 'export', 'read_spec', 'accept_spec', 'spec'], description: 'What to do. Default read.' },
        drawing: { type: 'string', description: 'A drawing\'s id or name (default the open one).' },
        sheet: { description: 'The sheet: its id, name, drawing number or 1-based number (default the open sheet). check: only that sheet\'s problems. export dxf: that sheet.', anyOf: [{ type: 'string' }, { type: 'integer' }] },
        view: { description: 'A view of the sheet: its id, label or 1-based place (default: the sheet\'s only duct plan). section: the duct plan it is cut on; edit_view: a duct plan or a section view.', anyOf: [{ type: 'string' }, { type: 'integer' }] },
        a_plan: { type: 'array', items: { type: 'number' }, description: 'section: the cut line\'s start, [x, y] building inches, y up.' },
        b_plan: { type: 'array', items: { type: 'number' }, description: 'section: the cut line\'s end, [x, y] building inches, y up.' },
        look: { type: 'string', enum: ['north', 'south', 'east', 'west', 'left', 'right'], description: 'section: the way it looks, across its line (left / right of a_plan to b_plan; default left).' },
        depth_in: { type: 'number', description: 'section, edit_view of a section: how far past its cut it looks, 12 to 1200 inches (default 120).' },
        look_other_way: { type: 'boolean', description: 'edit_view of a section: true turns it to look the other way.' },
        letter: { type: 'string', description: 'section, edit_view of a section: its letter (default the next free one).' },
        offset: { type: 'integer', description: 'read, check: the first item of each list (default 0).' },
        limit: { type: 'integer', description: 'read, check: items a list (default 25, at most 100).' },
        lists: { type: 'array', items: { type: 'string', enum: ['sheets', 'views', 'pieces', 'parts', 'labels', 'dims', 'drafts', 'notes', 'tables', 'clouds', 'refs'] }, description: 'read: only these lists (default all). parts: the air devices, boxes and units (for annotating); refs: what a plan can be dimensioned to.' },
        run: { type: 'string', description: 'read: only the pieces of this takeoff run.' },
        layout: { type: 'string', enum: ['bottom', 'side'], description: 'new_shop: bottom = 36 x 48 standing with the title strip along the bottom; side = 42 x 30 lying with it down the right.' },
        scale: { type: 'string', description: 'new_shop, plan_view, section, edit_view: 1/4" = 1\'-0" (default; a section: its plan\'s), 1/8", 3/16", 3/8" or 1/2" = 1\'-0".' },
        split: { type: 'boolean', description: 'new_shop: as many sheets as the job takes at the scale (default true); false: one sheet.' },
        background: { type: 'string', enum: ['sheet', 'back', 'none'], description: 'new_shop, edit_view: what the plan is drawn over (the takeoff\'s sheet, the background sheet, nothing).' },
        groups: { type: 'array', items: { type: 'string', enum: ['wall', 'door', 'window', 'fixture', 'other', 'grid', 'room', 'text', 'dim'] }, description: 'edit_view: the background\'s groups that show (text and dim only with background "back").' },
        project: { type: 'string', description: 'new_shop, set_title: the job title (owner, job name, city: lines).' },
        title: { type: 'string', description: 'new_shop, add_sheet, set_title: the drawing title (LEVEL 1 DUCTWORK); table: the table\'s title.' },
        // (0.118.0 B8x) the title strip's fields that stay the person's: taken so set_title can refuse them by name
        approved: { type: 'string', description: 'set_title: refused - the approvals, signatures, trades, revisions and notes of the title strip are the person\'s (Title Block in the DRAWING workspace).' },
        checked: { type: 'string', description: 'set_title: refused - the person\'s, as approved.' },
        trades: { description: 'set_title: refused - the person\'s, as approved.' },
        revisions: { description: 'set_title: refused - the person\'s, as approved (drawing_annotate issue issues a revision).' },
        revision: { description: 'set_title: refused - the person\'s, as approved.' },
        rev: { type: 'string', description: 'set_title: refused - the person\'s, as approved.' },
        notes: { description: 'set_title: refused - the person\'s, as approved.' },
        signed_by: { type: 'string', description: 'set_title: refused - the person\'s, as approved.' },
        job_number: { type: 'string', description: 'new_shop, set_title: the job number.' },
        dwg_no: { type: 'string', description: 'new_shop: the first sheet\'s drawing number (SD-101); add_sheet, set_title: this sheet\'s.' },
        drawn: { type: 'string', description: 'new_shop, set_title: who drew it (initials).' }, date: { type: 'string', description: 'set_title: the date as it should read on the strip.' },
        name: { type: 'string', description: 'new_shop: the drawing\'s name; add_sheet, set_title: the sheet\'s name (not one another sheet has).' },
        label: { type: 'string', description: 'new_shop, plan_view: the plan\'s title (DUCTWORK PLAN); section: its title (SECTION A-A).' },
        at_paper: { type: 'array', items: { type: 'number' }, description: 'plan_view, section: where its middle goes; table: its top-left corner. [x, y] paper inches from the sheet\'s top-left corner, y down.' },
        box_plan: { type: 'array', items: { type: 'number' }, description: 'crop, plan_view: [x0, y0, x1, y1] building inches, y up (x1 over x0, y1 over y0).' },
        whole: { type: 'boolean', description: 'crop: show the whole takeoff again.' },
        detail: { type: 'string', enum: ['coarse', 'medium', 'fine'], description: 'edit_view: coarse single line, medium double line, fine double line with the liner.' },
        match_lines: { type: 'boolean', description: 'edit_view: the match lines on or off (a plan that has them).' },
        labels: { type: 'boolean', description: 'edit_view: the duct labels (numbers, sizes, lengths, heights) on or off; section, edit_view of a section: the words - the cut ducts\' sizes and bottoms, CEILING and STRUCTURE with their heights.' },
        show_hidden_labels: { type: 'boolean', description: 'edit_view: bring back the labels that were hidden.' },
        kind: { type: 'string', enum: ['construction', 'legend', 'pieces', 'changes', 'hangers'], description: 'table: which one.' },
        hangers: { type: 'string', enum: ['off', 'on', 'lengths'], description: 'edit_view: the takeoff\'s hangers on the plan: not shown, shown, or shown with each rod\'s length; section, edit_view of a section: "on" or "off".' },
        rows: { type: 'array', items: { type: 'object', properties: { system: { type: 'string' }, pressure: { type: 'string' }, seal: { type: 'string', enum: ['', 'A', 'B', 'C'] }, rect: { type: 'string' }, round: { type: 'string' }, oval: { type: 'string' }, test: { type: 'string' } }, required: ['system'] }, description: 'table construction: a row a duct system (pressure as 2" W.C.). rect / round / oval / test come only from the specification.' },
        note: { type: 'string', description: 'table construction, accept_spec: the note under the construction table.' },
        findings: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, on: { type: 'boolean' }, to: { type: 'string' } }, required: ['id'] }, description: 'accept_spec: findings of read_spec ticked (on) or not, and where each goes (to: one of its places).' },
        per_column: { type: 'integer', description: 'table pieces: pieces in a column (5 to 200).' },
        from_spec: { type: 'boolean', description: 'table construction: the leakage classes and test pressure in rows were given by the person from the specification.' },
        all: { type: 'boolean', description: 'renumber: every sheet, not only this one.' },
        piece: { type: 'string', description: 'set_number: the piece id read gives.' },
        number: { description: 'set_number: the number (1, 2... or text up to 8 characters).', anyOf: [{ type: 'string' }, { type: 'integer' }] },
        allow_duplicate: { type: 'boolean', description: 'set_number: allow a number another piece of the sheet has.' },
        ids: { type: 'array', items: { type: 'string' }, description: 'delete: item ids from read (views, dims, notes, tables, drafts, clouds, duct labels).' },
        with_dependents: { type: 'boolean', description: 'delete: also delete what hangs on a view (its child views, dimensions, notes).' },
        remove_sheet: { type: 'boolean', description: 'delete: take the (empty) sheet away.' },
        format: { type: 'string', enum: ['pdf', 'dxf'], description: 'export: pdf (every sheet) or dxf (one sheet).' },
        path: { type: 'string', description: 'export: an absolute file path on this PC; read_spec: the absolute path of the spec PDF.' },
        overwrite: { type: 'boolean', description: 'export: replace an existing file.' },
      },
    },
  },
  {
    name: 'drawing_annotate',
    description: 'Write and draft on the DRAWING workspace\'s shop-drawing sheets (see drawing_sheet, which makes and reads them): the duct labels, tags, spot elevations, dimensions, notes, alignment, drafting, revision clouds and the next revision. Every change is one undo step (the undo tool takes it back); a refused call changes nothing and says the fix. It never drives the mouse tools. '
      + 'UNITS: _paper = paper inches from the sheet\'s top-left corner, y DOWN; _plan = building inches, y UP (the takeoff tool\'s inches; on a drafting entity given a view: that view\'s inches). IDS come from drawing_sheet read: labels "pl~<view>~<label>", pieces "<id>@0", parts (read lists ["parts"]), dims d..., notes n..., drafts k..., clouds rc.... sheet / view pick where to work (default the open sheet and its only duct plan). '
      + 'ACTIONS. "label": op "move" (dx_plan, dy_plan: how far the label moves, plan inches), "rotate" (a quarter turn, or degrees), "reset" (back where AlmostCAD puts it), "hide", "show", "leader" (mode on | off | auto), "end" (mode free | attached: a free end stays where the leader ends now), "unbend", "text" (text: words for a device, tag or fitting label; a piece number, length or size label is the duct\'s - set_number / the takeoff tool); ids = the labels. The answer gives each label\'s words and state. '
      + '"tag": a piece (piece) or an air device, box or unit (part) gets its label back where it was deleted or its kind is off in the label style (orient along | h | v, leader, lead_paper); "tag_all": every piece, size stretch, device and box with no label yet, by cats (numbers, sizes, devices, boxes), only (ids), on view or every plan; the plans\' labels are put on first in the same step; the answer counts what was tagged per category. '
      + '"spot": a spot elevation on a run (run, optional at_plan along it, show actual | top | bottom | both, leader, shoulder, orient, words at at_paper): the answer says the words it shows (CL= 10\'-4"). '
      + '"dim": a dimension on a duct plan between refs a and b (refs: {"duct": {run, seg, side 0 center | 1 left wall | -1 right wall}} a line, {"vtx": {run, i}} a run\'s end or bend, {"dev": {kind terminal | vav | equipment, tag}}, {"line": {g grid | wall, index}} a background line): two points, two parallel lines (the distance across) or one line\'s length (a only); at_paper places its line; it follows the duct. A ref that does not resolve is refused with the nearest valid ones (read lists ["refs"]). "quick_dim": box_plan across the plan, its grid lines and duct center lines dimensioned one to the next in a string at at_paper. '
      + '"note": text at at_paper (size_paper, color black | red, align), or with view and leader_plan a leader note pointing at a plan point. "align": ids (two, three for distribute) and mode left | center | right | top | middle | bottom | distH | distV (labels, notes, spots, balloons; a leader stays on what it names). '
      + '"draft": op create (default): kind (line, pline, circle, arc, ellipse, spline, point, xline, ray, refplane, arrow, donut, dline, breakline, matchline, insulation, region, symbol), shape (its geometry; points end in _paper on the paper, in _plan with view = a duct plan, where it moves and crops with the plan), style, color; op move (dx_paper, dy_paper) and rotate (degrees, about_paper) change drafting by id (not pinned). There is no free text drafting: a note is text (matchline and refplane carry words). '
      + '"cloud": a revision cloud round box_paper (or view + box_plan), rev (default the next to issue); "cloud_changes": clouds round what changed since each sheet was last issued, the next revision in the deltas (refused while nothing has been issued: the first issue is the person\'s); "issue_preview": the next revision, each sheet and what changed on it since it was issued, nothing changed. "issue": issuing the set is the PERSON\'S decision: refused unless confirmed_by_person is true AND rev, date, desc and by are all given by them (none is filled in); sheets (default the ones issue_preview shows checked), cloud, clear_old; it never prints a PDF.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['label', 'tag', 'tag_all', 'spot', 'dim', 'quick_dim', 'note', 'align', 'draft', 'cloud', 'cloud_changes', 'issue_preview', 'issue'], description: 'What to do.' },
        drawing: { type: 'string', description: 'A drawing\'s id or name (default the open one).' },
        sheet: { description: 'The sheet: its id, name, drawing number or 1-based number (default the open sheet). issue: not used; see sheets.', anyOf: [{ type: 'string' }, { type: 'integer' }] },
        view: { description: 'A duct plan of the sheet: its id, label or 1-based place (default: the sheet\'s only plan). draft: draw on this plan instead of the paper.', anyOf: [{ type: 'string' }, { type: 'integer' }] },
        ids: { type: 'array', items: { type: 'string' }, description: 'label, align, draft move / rotate: the item ids from drawing_sheet read.' },
        id: { type: 'string', description: 'label: one label id (instead of ids).' },
        op: { type: 'string', enum: ['move', 'rotate', 'reset', 'hide', 'show', 'leader', 'end', 'unbend', 'text', 'create'], description: 'label: move | rotate | reset | hide | show | leader | end | unbend | text. draft: create (default) | move | rotate.' },
        mode: { type: 'string', enum: ['on', 'off', 'auto', 'free', 'attached', 'left', 'center', 'right', 'top', 'middle', 'bottom', 'distH', 'distV'], description: 'label op leader: on | off | auto; op end: free | attached. align: left | center | right | top | middle | bottom | distH | distV.' },
        dx_plan: { type: 'number', description: 'label move: how far right (building inches, y up plan).' },
        dy_plan: { type: 'number', description: 'label move: how far up the sheet (building inches).' },
        degrees: { type: 'number', description: 'label rotate (optional: a quarter turn without it), draft rotate: degrees counterclockwise as the sheet is read.' },
        text: { type: 'string', description: 'label op text: the label\'s words; note: the note\'s words.' },
        piece: { type: 'string', description: 'tag: a shop piece id from read.' },
        part: { type: 'string', description: 'tag: an air device, box or unit key (read, lists ["parts"]).' },
        cats: { type: 'array', items: { type: 'string', enum: ['numbers', 'sizes', 'devices', 'boxes'] }, description: 'tag_all: the categories (default all).' },
        only: { type: 'array', items: { type: 'string' }, description: 'tag_all: only these shop piece ids and part keys.' },
        orient: { type: 'string', description: 'tag, tag_all: "along" (the duct\'s way, default), "h" or "v". spot: "h" or "v" (the words\' direction).' },
        leader: { type: 'boolean', description: 'tag, tag_all: put the tag off its duct on a leader (default false). spot: a leader to the words (default true).' },
        lead_paper: { type: 'number', description: 'tag, tag_all: the leader\'s length in paper inches (default 0.5).' },
        run: { type: 'string', description: 'spot: the takeoff run (SA-1) whose height it gives.' },
        at_plan: { type: 'array', items: { type: 'number' }, description: 'spot: the point of the plan to read, [x, y] building inches, y up (default the middle of the run\'s longest straight). dim: where on line a to measure a distance across two lines.' },
        show: { type: 'string', enum: ['actual', 'top', 'bottom', 'both'], description: 'spot: which elevation (default actual: the centre line).' },
        shoulder: { type: 'boolean', description: 'spot: the shoulder on the leader (default true).' },
        a: { type: 'object', description: 'dim: the first ref: {"duct": {run, seg, side}} | {"vtx": {run, i}} | {"dev": {kind, tag}} | {"line": {g, index}}.' },
        b: { type: 'object', description: 'dim: the second ref (leave out for one line\'s length).' },
        box_plan: { type: 'array', items: { type: 'number' }, description: 'quick_dim, cloud (with view): [x0, y0, x1, y1] building inches, y up (x1 over x0, y1 over y0).' },
        box_paper: { type: 'array', items: { type: 'number' }, description: 'cloud: [x0, y0, x1, y1] paper inches from the top-left corner, y down.' },
        at_paper: { type: 'array', items: { type: 'number' }, description: 'spot: where its words go. dim, quick_dim: where the dimension line / string goes. note: where it starts (needed). [x, y] paper inches from the top-left corner, y down.' },
        leader_plan: { type: 'array', items: { type: 'number' }, description: 'note: the plan point its leader points at [x, y] (building inches, y up; needs view).' },
        size_paper: { type: 'number', description: 'note: the letters\' height in paper inches: 0.1, 0.125 (default), 0.18, 0.25 or 0.5.' },
        color: { type: 'string', description: 'note: black | red. draft: black, red, orange, green, cyan, blue, magenta, gray, light gray.' },
        align: { type: 'string', enum: ['start', 'middle'], description: 'note: left (default) or centred.' },
        kind: { type: 'string', enum: ['line', 'pline', 'circle', 'arc', 'ellipse', 'spline', 'point', 'xline', 'ray', 'refplane', 'arrow', 'donut', 'dline', 'breakline', 'matchline', 'insulation', 'region', 'symbol'], description: 'draft create: the entity.' },
        shape: { type: 'object', description: 'draft create: its geometry; keys by kind (* needed; paper -> _paper, with view -> _plan): line a* b*; pline pts* bulges closed; circle c* r*; arc c* r* a0_deg* da_deg*; ellipse c* ax* ratio* t0_deg t1_deg; spline pts* closed; point p* look (dot cross x circle); xline / ray p* dir*; refplane a* b* name; arrow a* b* ends (end both) head (filled open dot tick) size; donut c* r0 r1*; dline pts* w* just caps; breakline a* b* size; matchline a* b* text; insulation pts* w*; region loops* [{pts, bulges}] fill (solid, diagonalUp, crosshatch ...) edge pscale pang mask; symbol sym* (north hanger trapeze damper fireDamper accessDoor vanes flex) at* ang size len flip. Points are [x, y]; lengths r, r0, r1, w are paper inches on the paper and building inches on a view.' },
        style: { type: 'string', description: 'draft create: thin (default), medium, wide, hidden, center, phantom, dashed or overhead.' },
        dx_paper: { type: 'number', description: 'draft move: how far right (paper inches).' },
        dy_paper: { type: 'number', description: 'draft move: how far DOWN the sheet (paper inches).' },
        about_paper: { type: 'array', items: { type: 'number' }, description: 'draft rotate: the point to turn about [x, y] paper inches y down (default the middle of the drafting).' },
        rev: { type: 'string', description: 'cloud: the revision it belongs to (default the next). issue: the revision number, given by the person.' },
        confirmed_by_person: { type: 'boolean', description: 'issue: true only when the person said to issue the set now.' },
        date: { type: 'string', description: 'issue: the date as the person gave it (MM/DD/YY).' },
        desc: { type: 'string', description: 'issue: the description they gave (ISSUED FOR REVIEW).' },
        by: { type: 'string', description: 'issue: their initials.' },
        sheets: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'integer' }] }, description: 'issue: the sheets to issue (default: the ones issue_preview shows as checked).' },
        cloud: { type: 'boolean', description: 'issue: cloud what changed (default: as the Issue Set dialog does).' },
        clear_old: { type: 'boolean', description: 'issue: take the clouds of earlier revisions off the sheets issued (default as the dialog does).' },
      },
      required: ['action'],
    },
  },
  {
    name: 'set_view',
    description: 'Point the user\'s camera at a standard view and fit the model (in DESIGN, or in RENDER, where it stays).',
    inputSchema: { type: 'object', properties: { view: { type: 'string', enum: ['iso', 'front', 'back', 'top', 'bottom', 'left', 'right', 'home'] }, fit: { type: 'boolean' } }, required: ['view'] },
  },
  {
    name: 'display_settings',
    description: 'The 3D view\'s Display Settings (the menu on the bottom bar). graphics_preset: "performance" (the plain look, fastest), "quality" (the design lit by an environment, bodies in the finish of their physical material, with Ground Shadow, Ambient Occlusion and Anti-Aliasing) or "custom" (Quality with the effects chosen in effects). environment (Quality and Custom): Photo Booth, Grey Room, Dark Sky, Tranquility Blue, Infinity Pool or River Rubicon. effects (Quality and Custom; changing one makes the preset Custom): environment_dome (the environment shown behind the design), ground_shadow, ambient_occlusion, anti_aliasing. visual_style: "shaded_edges" (Shaded with Visible Edges Only), "shaded" or "wireframe". camera: "orthographic", "perspective" or "perspective_ortho_faces". action "get" (default) reports them all with the choices; "set" changes what it is given (in that order) and saves it as the menu does: a view setting, not an undo step. snapshot pictures are drawn in the look that is on.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'set'] },
        graphics_preset: { type: 'string', enum: ['performance', 'quality', 'custom'] },
        environment: { type: 'string', description: 'An environment by name ("Photo Booth") or id ("photoBooth").' },
        effects: { type: 'object', properties: { environment_dome: { type: 'boolean' }, ground_shadow: { type: 'boolean' }, ambient_occlusion: { type: 'boolean' }, anti_aliasing: { type: 'boolean' } } },
        visual_style: { type: 'string', enum: ['shaded_edges', 'shaded', 'wireframe'] },
        camera: { type: 'string', enum: ['orthographic', 'perspective', 'perspective_ortho_faces'] },
      },
    },
  },
  {
    name: 'scene_settings',
    description: 'The RENDER workspace and its Scene Settings: the design set up as a picture — lit by an environment, on a background, over a ground shadow, through a camera, inside a frame of the aspect ratio. The scene is kept with the design (every change one undo step); a design with none of its own shows the saved defaults (Save As Defaults) or AlmostCAD\'s. '
      + 'action "get" (default): the scene, where it comes from (design, saved_defaults or jdcad_defaults), the frame\'s proportions and the choices; it leaves the user where they are. '
      + '"set" (shows RENDER): what is given, as one undo step — environment (a name from the library — "get" lists what this copy has: every copy draws Sharp Highlights, Soft Light, Warm Light, Cool Light, Grid Light, Rim Highlights, Photo Booth, Grey Room, Dark Sky, Tranquility Blue, Infinity Pool and River Rubicon; the photographed ones (Photo Studio, Cyclorama, Shop Floor, Workshop, Warehouse, Open Sky, Field, Plaza) only where this copy carries their files; or one of My Environments by its name), '
      + 'brightness_lux (0 to 100000; 1000 lights the design as DESIGN\'s Quality look does), rotation_deg (the environment turned about the up axis, -180 to 180), background ("solid_color" or "environment": the environment shown behind the design), color (the solid background: "#rrggbb" or "r, g, b"), ground_plane (the soft shadow under the design), ground_offset (inches or an expression, up from the lowest point shown; negative goes below it), '
      + 'camera ("perspective" or "orthographic"), focal_length_mm (5 to 1000, a 35 mm camera\'s lens: 35 wide, 90 the default, 200 long; perspective only), exposure_ev (-15 to 25; one more halves the light, 8.6 draws as DESIGN), aspect_ratio (the picture\'s proportions: "current_viewport", "1:1", "4:3", "16:9", "5:4", "4:5" or any "W:H" from 1:10 to 10:1 as custom). '
      + '"attach_environment": path (a .hdr or .exr panorama on this PC, twice as wide as tall, e.g. one downloaded from polyhaven.com) goes into My Environments (Documents\\AlmostCAD\\My Environments) and lights the scene (use: false only keeps it). '
      + '"save_defaults": this scene for every design that has none of its own (Defaults > Save As Defaults, a preference: no undo step). "restore_saved_defaults" / "restore_defaults": the scene back to the saved defaults / to AlmostCAD\'s (one undo step). '
      + '"open": show the RENDER workspace (dialog: true also opens the Scene Settings dialog); "close": back to DESIGN. Works with the Scene Settings dialog open (it follows). capture_image saves the picture.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'set', 'attach_environment', 'save_defaults', 'restore_saved_defaults', 'restore_defaults', 'open', 'close'] },
        environment: { type: 'string', description: 'An environment by name ("Soft Light") or id ("softLight"), or one of My Environments by its name.' },
        brightness_lux: { type: 'number' },
        rotation_deg: { type: 'number' },
        background: { type: 'string', enum: ['solid_color', 'environment'] },
        color: { type: 'string', description: 'The solid background: "#rrggbb" or "r, g, b" (0 to 255 each).' },
        ground_plane: { type: 'boolean' },
        ground_offset: value,
        camera: { type: 'string', enum: ['perspective', 'orthographic'] },
        focal_length_mm: { type: 'number' },
        exposure_ev: { type: 'number' },
        aspect_ratio: { type: 'string', description: '"current_viewport", "1:1", "4:3", "16:9", "5:4", "4:5", or "W:H" (custom, e.g. "3:2"; from 1:10 to 10:1).' },
        dof: { type: 'boolean', description: 'Depth of field in the path tracer (in_canvas_render, render_to_file): off by default; perspective only.' },
        focus_distance: { ...value, description: 'Depth of field: how far in front of the camera the picture is sharp (inches or with units).' },
        f_stop: { type: 'number', description: 'Depth of field: the aperture, 0.5 to 64 (a smaller number blurs more around the focus); "aperture" is taken as the same word.' },
        path: { type: 'string', description: 'attach_environment: the absolute path of a .hdr or .exr file on this PC.' },
        use: { type: 'boolean', description: 'attach_environment: light the scene with it (default true).' },
        dialog: { type: 'boolean', description: 'open: also open the Scene Settings dialog.' },
      },
    },
  },
  {
    name: 'in_canvas_render',
    description: 'RENDER > In-canvas Render: the view path traced on the graphics card (light bouncing between the parts, true reflections, soft shadows), filling in until it reaches its samples, then denoised. It shows RENDER. action "start" (waits until it renders; wait_samples: also wait until that many samples are in), "stop", "pause" / "resume", "status" (state: starting | building | rendering | denoising | done | paused | off; samples, max, seconds, size, the graphics card), "quality" (quality: draft 64 | good 256 | final 1024 samples, kept for next time). A change to the view, the design or the scene starts it over. While it is on, capture_image saves its picture. Needs a graphics card with WebGPU: "start" says so when there is none.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['start', 'stop', 'pause', 'resume', 'status', 'quality'] },
        quality: { type: 'string', enum: ['draft', 'good', 'final'] },
        wait_samples: { type: 'integer', description: 'start / status: wait (up to 120 s) until this many samples are in.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'simulation',
    description: 'The SIMULATION workspace (for frames): a frame study of the design\'s frame members (Insert Frame): supports, loads, pinned member ends and grades, solved for each member\'s stress, its safety factor against yield and column buckling, and how far the frame moves. The study is kept with the design (every change one undo step); results are worked out by solve. Inches and pounds. '
      + 'action "state" (default): the studies, the active study\'s members (name, section, grade, start and end points), joints (where a support or a joint load can go), supports, loads (each with its id), pinned ends, own weight, and the last results (stale: the study or the frame changed since). '
      + '"open" / "close": show SIMULATION / back to DESIGN. "new_study" (name). "activate", "rename" (study, name), "delete_study" (study). '
      + '"add_support": joints (one [x, y, z] or a list, each within 0.05 in of a joint), kind fixed (does not move or turn) | pinned (does not move, free to turn) | roller (rests on what it is on), rests_on (roller: "z" a level surface, "x" / "y" a wall facing that way). '
      + '"add_force": force_lb and direction (down, up, +x, -x, +y, -y), on joints (one point or a list) or along a member (member, and t: 0 its start to 1 its end). "add_spread_load": members (names), lb_per_ft, direction. '
      + '"pin_ends": member and end (start, end, both): a bolted end carries no bending through the joint. "set_grade": members and grade (a grade\'s name or key: ASTM A36, A992, A500 Grade C...; "as modeled" for its material\'s). "own_weight": on (true / false). "remove": id (a support\'s or a load\'s, from state). '
      + '"solve": the results: the least safety factor and what sets it in words, and each member\'s safety factor (under 1 it yields or buckles; AISC\'s allowable strength design asks 1.67), stress_ksi, sag (L/x), moves_in, axial force; or why it cannot solve. "show": result (safety_factor, stress, deflection, forces) and moved (the deformed shape) in RESULTS. '
      + '"report": path (a .pdf on this PC) saves the report (an existing file is only replaced with overwrite: true); without a path it opens the print dialog. It checks yielding and column buckling only: not a beam\'s sideways buckling, thin walls, welds, bolts or connections. '
      // --- c117s --- the other study types and solid bodies
      + 'Other study types (c117s): "new_study" with type static | modal | thermal | thermal_stress | buckling | shape and model "frame" (the frame members: static, modal, buckling) or "solid" (solid bodies: every type; bodies: names, else every body shown); modes (modal, buckling: 1 to 30), free (modal: no supports). '
      + 'A solid study is set up on faces ({"body": ..., "face": ...} references, as add_feature\'s; find_geometry lists faces): "add_support" faces, kind fixed | pin (radial, axial, tangential: which ways a round face is held) | frictionless; "add_force" faces, force_lb, direction normal (into the faces) | down | up | +x | -x | +y | -y; "add_pressure" faces, psi; "add_moment" faces, moment_inlb, axis (+x | -x | +y | -y | +z | -z: a twist about the axis through the faces\' middle, right-hand rule; static stress, buckling, thermal stress and shape studies); "add_thermal" thermal temperature (faces, temperature_f) | convection (faces, film in BTU/hr·ft²·°F, ambient_f) | heat (faces, btu_hr) | internal (bodies, btu_hr) | radiation (faces, emissivity, ambient_f); "set_grade" bodies, grade (a material: ASTM A36, Aluminum 6061-T6...); "set_mesh" size (inches or "auto"), curvature, faces + local_size (finer there); "set_contact" bodies (two), contact bonded | separation | sliding; "add_preserve" faces + distance, or bodies; "add_obstacle" bodies; "add_symmetry" plane ("XY", a construction plane, a flat face); "set_study" modes, free, ref_f (thermal stress: the stress-free °F), target (shape: the share of mass kept, 0.05 to 0.95), iterations. id with an add_ action edits that item. '
      + '"solve" meshes and solves a solid study (it can take a minute; the answer has the results: the least safety factor and where, the most stress (psi), displacement (in), temperatures (°F), heat flux, each mode\'s Hz or load multiplier, the mass kept). "show": result (also temperature, heat_flux, modes, shape), mode (1 = the first), animate, threshold (shape, 0.05 to 0.95). "probe": point [x, y, z] (and result): the value there. "compare": studies (two names): each one\'s key numbers (solved first when needed). "export_shape": path (.stl): the optimized shape as an STL mesh. "promote_mesh" (name): the optimized shape at the threshold shown put in the design as a mesh body (one undo step; Convert Mesh, add_feature mesh.convert, makes it a solid). '
      // --- 0.113.0 c117g --- GENERATIVE DESIGN (its own workspace beside SIMULATION)
      + 'Generative design (c117g): "gen_new_study" (name) makes a generative study and opens GENERATIVE DESIGN; "gen_state" says the active one. "gen_set": preserve (body names: the bodies every outcome keeps; constraints and loads go on their faces), obstacles (body names it stays out of), obstacle_offset (in), starting_shape (a body name, or null), plane (a symmetry plane: "XY", a construction plane, a flat face), objective minimize_mass (safety_factor, default 2) | maximize_stiffness (mass_lb), displacement_in (a limit, or null), materials (1 to 4 names: each makes outcomes), methods (each makes outcomes: [{method: unrestricted | additive (direction: the build direction, overhang_deg) | mill_2_5_axis | mill_3_axis (tool_directions: ["+z", "-z"...], tool_diameter) | cut_2_axis (direction: the cut, thickness: the plate, in)}]), resolution coarse | medium | fine, iterations. '
      + '"gen_case": a new load case (name, gravity), or case (a name) to make it active (and set its gravity / name). "gen_add_constraint" faces (on preserve geometry), kind fixed | pin (radial, axial, tangential) | frictionless: in the active load case. "gen_add_load" faces, load force (force_lb, direction normal | down | up | +x | -x | +y | -y) | pressure (psi) | moment (moment_inlb, axis +x..-z). "gen_remove" id. '
      + '"gen_generate": makes every material x method outcome on this PC (two at a time; minutes each) and answers each one\'s mass_lb, safety_factor, max_stress_psi, displacement_in (its shape studied again by static stress in every load case) and solve_seconds. "gen_outcomes": the outcomes with those numbers (outcome: one to show in the canvas, step: its shape at that iteration). '
      + '"gen_export" outcome (id, name or number), as solid (a body of the design) | mesh (a mesh body: Convert Mesh makes it a solid) | stl (path) | sketch (a 2-axis cut: its profile sketched and extruded to the plate) | dxf (path: the profile for the plasma table, true arcs), name.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['state', 'open', 'close', 'new_study', 'activate', 'rename', 'delete_study', 'add_support', 'add_force', 'add_spread_load', 'pin_ends', 'set_grade', 'own_weight', 'remove', 'solve', 'show', 'report', 'add_pressure', 'add_thermal', 'set_mesh', 'set_contact', 'add_preserve', 'add_obstacle', 'add_symmetry', 'set_study', 'probe', 'compare', 'export_shape', 'promote_mesh', 'add_moment', 'gen_state', 'gen_open', 'gen_new_study', 'gen_set', 'gen_case', 'gen_add_constraint', 'gen_add_load', 'gen_remove', 'gen_generate', 'gen_outcomes', 'gen_export'] },
        // --- c117s ---
        type: { type: 'string', enum: ['static', 'modal', 'thermal', 'thermal_stress', 'buckling', 'shape'], description: 'new_study: the study type.' },
        model: { type: 'string', enum: ['frame', 'solid'], description: 'new_study: the frame members or solid bodies.' },
        bodies: { type: 'array', items: { type: 'string' }, description: 'Body names (new_study, set_grade, add_thermal internal, set_contact, add_preserve, add_obstacle).' },
        faces: { description: 'Faces of solid bodies: a {"body", "face"} reference or a list of them.' },
        psi: { type: 'number' },
        thermal: { type: 'string', enum: ['temperature', 'convection', 'heat', 'internal', 'radiation'] },
        temperature_f: { type: 'number' }, film: { type: 'number', description: 'BTU/hr·ft²·°F' }, ambient_f: { type: 'number' }, btu_hr: { type: 'number' }, emissivity: { type: 'number' },
        radial: { type: 'boolean' }, axial: { type: 'boolean' }, tangential: { type: 'boolean' },
        size: { description: 'set_mesh: the element size in inches, or "auto".' }, curvature: { type: 'boolean' }, local_size: { type: 'number' },
        contact: { type: 'string', enum: ['bonded', 'separation', 'sliding'] },
        distance: { type: 'number', description: 'add_preserve: how far around the faces (inches).' },
        plane: { description: 'add_symmetry: "XY", "XZ", "YZ", a construction plane or a flat face.' },
        modes: { type: 'integer' }, free: { type: 'boolean' }, ref_f: { type: 'number' }, target: { type: 'number' }, iterations: { type: 'integer' },
        mode: { type: 'integer', description: 'show: the mode shown (1 = the first).' }, animate: { type: 'boolean' }, threshold: { type: 'number' },
        point: { type: 'array', items: { type: 'number' }, description: 'probe: [x, y, z] in inches.' },
        studies: { type: 'array', items: { type: 'string' }, description: 'compare: two study names.' },
        // --- end c117s ---
        // --- 0.113.0 c117g --- generative design
        preserve: { type: 'array', items: { type: 'string' }, description: 'gen_set: preserve geometry (body names).' },
        obstacles: { type: 'array', items: { type: 'string' }, description: 'gen_set: obstacle geometry (body names).' },
        obstacle_offset: { type: 'number', description: 'gen_set: inches beyond the obstacles kept clear.' },
        starting_shape: { type: ['string', 'null'], description: 'gen_set: a body that is the design space (null: the box around the preserve geometry).' },
        objective: { type: 'string', enum: ['minimize_mass', 'maximize_stiffness'] },
        safety_factor: { type: 'number' }, mass_lb: { type: 'number', description: 'gen_set maximize_stiffness: the mass target.' },
        displacement_in: { type: ['number', 'null'], description: 'gen_set: the most it may move (null: no limit).' },
        materials: { type: 'array', items: { type: 'string' }, description: 'gen_set: 1 to 4 material names.' },
        methods: { type: 'array', items: { type: 'object', properties: { method: { type: 'string', enum: ['unrestricted', 'additive', 'mill_2_5_axis', 'mill_3_axis', 'cut_2_axis'] }, direction: { type: 'string' }, tool_directions: { type: 'array', items: { type: 'string' } }, overhang_deg: { type: 'number' }, tool_diameter: { type: 'number' }, thickness: { type: 'number' } }, required: ['method'] }, description: 'gen_set: the manufacturing methods.' },
        resolution: { type: 'string', enum: ['coarse', 'medium', 'fine'] },
        case: { type: 'string', description: 'gen_case: a load case by name.' }, new: { type: 'boolean', description: 'gen_case: make a new one even when case is given (its name).' }, gravity: { type: 'boolean' },
        load: { type: 'string', enum: ['force', 'pressure', 'moment'] }, moment_inlb: { type: 'number' }, axis: { type: 'string', enum: ['+x', '-x', '+y', '-y', '+z', '-z'] },
        outcome: { description: 'gen_outcomes / gen_export: an outcome\'s id, name or number (1 = the first).' }, step: { type: 'integer', description: 'gen_outcomes: show the outcome at that iteration.' },
        as: { type: 'string', enum: ['solid', 'mesh', 'stl', 'sketch', 'dxf'] },
        // --- end 0.113.0 c117g ---
        study: { type: 'string', description: 'A study by its name (activate, rename, delete_study).' },
        name: { type: 'string', description: 'new_study / rename: the study\'s name; promote_mesh: the mesh body\'s name (default "<study> shape").' },
        joints: { description: 'add_support / add_force: a joint [x, y, z] or a list of them (inches).' },
        kind: { type: 'string', enum: ['fixed', 'pinned', 'roller', 'pin', 'frictionless'] },
        rests_on: { type: 'string', enum: ['z', 'x', 'y'] },
        force_lb: { type: 'number' },
        lb_per_ft: { type: 'number' },
        direction: { type: 'string', enum: ['down', 'up', '+x', '-x', '+y', '-y', 'normal'] },
        member: { type: 'string', description: 'A frame member by its body name (state lists them).' },
        members: { type: 'array', items: { type: 'string' } },
        t: { type: 'number', description: 'add_force along a member: 0 its start, 1 its end.' },
        end: { type: 'string', enum: ['start', 'end', 'both'] },
        grade: { type: 'string' },
        on: { type: 'boolean' },
        id: { type: 'string' },
        result: { type: 'string', enum: ['safety_factor', 'stress', 'deflection', 'forces', 'temperature', 'heat_flux', 'modes', 'shape'] },
        moved: { type: 'boolean' },
        path: { type: 'string' },
        overwrite: { type: 'boolean', description: 'report: replace an existing file (default false: refused).' },
      },
    },
  },
  {
    name: 'capture_image',
    description: 'RENDER > Capture Image: the picture RENDER shows — what is inside the frame of the scene\'s aspect ratio, in the scene\'s look (scene_settings) — saved as a PNG or JPG file. It shows RENDER. path: an absolute .png, .jpg or .jpeg path on this PC (an existing file is only replaced with overwrite: true). width and / or height in pixels, 16 to 4096: give one and the other keeps the frame\'s proportions (both: they must keep them); default 1920 wide. transparent (PNG only): no background — the ground shadow stays, see-through. preview: true also returns the picture, smaller, to look at. Only when the user asks for a picture.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        width: { type: 'integer' },
        height: { type: 'integer' },
        transparent: { type: 'boolean' },
        overwrite: { type: 'boolean' },
        preview: { type: 'boolean' },
      },
      required: ['path'],
    },
  },
  {
    name: 'component',
    description: 'Components: "activate" one (new sketches and features go in it and the rest shows faded; component "top level" goes back), "ground" / "unground" (Move/Copy leaves a grounded component where it is), "show" / "hide" / "isolate" (everything else hides) / "unisolate" (shows again what isolate hid), "rename" (name; names are unique), "delete" (the component, the ones inside it and everything in them, as one Remove step on the timeline), "new" (New Component: ONE component holding all the bodies given, From Bodies - or an empty one with no bodies; name, parent, activate), "from_bodies" (Create Components from Bodies: EACH of the bodies becomes a component of its own, named after it - two bodies make two components; to put several bodies in one component use "new"). '
      + '"paste": a linked copy of the component (Paste: "<name>:2", ":3" ...; a change to one, made on any copy, changes every copy; each copy has its own place), in parent (default: the active component), moved by move [dx, dy, dz] from where it lands (on the copied one); "paste_new": a separate copy with its own timeline steps (Paste New), the same way. '
      + 'Make a component with add_feature component.new (inputs: type "empty" | "bodies", bodies, name, parent, activate); put bodies in one with add_feature component.assign (inputs: bodies, component). get_state lists the components (a copy with linked_copy_of; a component inside one with in_linked_copy) and which one is active. '
      + '(0.113.0) Assemblies: "insert_design": path (an .ac3d) comes in as a linked component named after it (it updates when that file changes; its bodies can be moved, not changed), move [dx, dy, dz] then; "linked_designs" lists them and the Derive steps (file, path, linked, changed); "get_latest": component (or a Derive step\'s name; default every one) read again from its file; "break_link": component (or the Derive step): this design\'s own from now on; "derive": path and the names in that design of bodies, sketches, parameters to bring in linked; "interference": components and / or bodies (default every shown body), coincident (also pairs that only touch): each overlapping pair with volume_in3 and at, each body as a / b (its name), a_id / b_id (its id, which every other tool takes too) and a_component / b_component (the components it is in, outermost first: "Skid:1 > Deck:1", or "top level"); "contact_sets": enabled true / false (parts in a contact set stop where they touch while a joint moves them). '
      + 'add_feature commands: rigidgroup (comps: components that then move as one; dissolve = delete_features), joint.origin (o2: a face / edge pick, angle, ox, oy, oz, flip; joints then take {"joint_origin": name} as a snap), constrain (ctype "tangent" | "center", g1: faces on the component that moves, g2: faces on the other (tangent one each, a cylinder or sphere on one side; center one face and two parallel faces), offset, flip, limits with min, max, rest), motionlink (j1, k1 (its motion: rotate, slide ...), a1A (rotation) or a1L (distance), j2, k2, a2A or a2L, offA or offL, reverse: joint 2 moves a2 for every a1 of joint 1, from the offset; driving either drives the other), contact.new (members: components or bodies).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['new', 'activate', 'ground', 'unground', 'show', 'hide', 'isolate', 'unisolate', 'rename', 'delete', 'from_bodies', 'paste', 'paste_new', 'insert_design', 'linked_designs', 'get_latest', 'break_link', 'derive', 'interference', 'contact_sets'] },
        component: { type: 'string', description: 'The component: its name ("Bracket", or "Bracket:2" for a copy); "top level" for activate.' },
        name: { type: 'string', description: 'rename: the new name; new: the new component\'s name (default the next ComponentN).' },
        bodies: { type: 'array', items: { type: 'string' }, description: 'new: the bodies the one new component holds; from_bodies: body names or ids, each made a component of its own; derive: body names in that design; interference: bodies to check.' },
        activate: { type: 'boolean', description: 'new: make the new component the active one (default: an empty one is, one from bodies is not).' },
        parent: { type: 'string', description: 'paste / paste_new: the component the copy goes in ("top level"); default the active one.' },
        move: { type: 'array', items: { type: ['number', 'string'] }, description: 'paste / paste_new / insert_design: [dx, dy, dz] (inches, or with units) from where the copy lands.' },
        path: { type: 'string', description: 'insert_design / derive: the design file (.ac3d), an absolute path on this PC.' },
        sketches: { type: 'array', items: { type: 'string' }, description: 'derive: sketch names in that design.' },
        parameters: { type: 'array', items: { type: 'string' }, description: 'derive: user parameter names in that design.' },
        components: { type: 'array', items: { type: 'string' }, description: 'interference: components to check (their own bodies against each other too).' },
        coincident: { type: 'boolean', description: 'interference: also list pairs that only touch face to face.' },
        enabled: { type: 'boolean', description: 'contact_sets: true turns them on, false off.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'explode',
    description: 'Exploded view: pull the bodies apart to show how the design goes together. The model itself does not change; the arrangement is saved with the design and each change is one undo step. '
      + 'action "auto" (default): every visible body comes away from the biggest piece (or stays_put), which stays where it is; screws, washers and nuts come out of their holes along their axis; with "bodies" only those are arranged and the rest stay where they are. '
      + '"move": the bodies move by "move" [dx, dy, dz] from where they are now. "put_back": the bodies (or all) go back in place. "amount": only change how far apart it shows. '
      + 'amount is 0-100 percent apart: a view setting like the camera (not an undo step); auto and move show it fully apart. It is slid by hand in the Sliders panel. While a modeling command or a sketch is open the design shows put together.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['auto', 'move', 'put_back', 'amount'] },
        bodies: { type: 'array', items: { type: 'string' }, description: 'Body names or ids.' },
        stays_put: { type: 'string', description: 'auto: the body that stays where it is (default: the biggest piece).' },
        spacing: { ...value, description: 'auto: the gap between pieces (default: 15 % of the design size, 1/2 in to 24 in).' },
        frames: { type: 'string', enum: ['together', 'apart'], description: 'auto: the members of one frame (one Insert Frame) move as one piece (together, the default) or each on its own.' },
        move: { type: 'array', items: value, description: 'move: [dx, dy, dz], inches or expressions.' },
        amount: { type: 'number', description: 'Percent apart, 0 to 100.' },
        trail_lines: { type: 'boolean', description: 'Dashed lines from where each piece sits to where it is shown.' },
      },
    },
  },
  {
    name: 'build_steps',
    description: 'Build instructions: the steps the design goes together in, made from the exploded view (what stays put first, then each piece closest first; screws, washers and nuts go in with the plate they hold). The user plays them in the BUILD STEPS panel; export build_pdf prints them as 11 x 17 build sheets and build_html saves one web page with the 3D model. '
      + 'action "get" (default): the steps with their bodies, the parts each puts on (counted like the bill of materials) and their notes. "make": make the steps from the exploded view (an exploded view is made first when there is none); when the design has steps already it is refused unless replace: true (steps renamed, reordered or noted by hand are replaced). '
      + '"rename" / "note": a step\'s name / note (note "" takes it off). "move": a step one place up (earlier) or down. "merge": a step into the one before it. "delete": a step (its bodies join the step before it; the first step\'s join the next). "move_bodies": bodies into a step. '
      + '"show": open the BUILD STEPS panel at a step (0 = the overview: everything pulled apart), e.g. before a snapshot; "close": close the panel. Each change is one undo step. Bodies hidden in the browser are left out; visible bodies in no step are listed as "Other parts".',
    inputSchema: {
      type: 'object',
      properties: {
        replace: { type: 'boolean', description: 'make: make the steps again over the ones the design has (default false: refused).' },
        action: { type: 'string', enum: ['get', 'make', 'rename', 'note', 'move', 'merge', 'delete', 'move_bodies', 'show', 'close'] },
        step: { description: 'The step: its number (1 = the first) or its name. show: 0 = the overview (the default).', anyOf: [{ type: 'number' }, { type: 'string' }] },
        name: { type: 'string', description: 'rename: the new name.' },
        note: { type: 'string', description: 'note: printed with the step on the build sheets and the web page ("" takes it off).' },
        direction: { type: 'string', enum: ['up', 'down'], description: 'move: up = one place earlier.' },
        bodies: { type: 'array', items: { type: 'string' }, description: 'move_bodies: body names or ids.' },
      },
    },
  },
  {
    name: 'shop',
    description: 'The SHOP workspace: The user\'s shop floor with generic virtual machines (plasma table, laser table, shear, press brake, TDC machine, Pittsburgh machine, edger, beader, rolls, welding table, spot welder, pin spotter) that play what they do, the design\'s pieces going through them (the job flow) and the checks each machine makes. '
      + 'action "state" (default): the machines on the floor (each with its size and what it does), the design\'s pieces with the machines each goes through (route), and the simulation open (its facts, steps, checks and where the player is). "open": show the SHOP workspace; "close": back to DESIGN. '
      + '"simulate": play a machine (machine: its id or type: plasma, laser, shear, brake, tdc, pittsburgh, edger, beader, rolls, weldTable, spotWelder, pinSpotter) with a design piece (piece: a body name or id; default the piece in the bottom bar); a piece the machine does not work is refused (its route in state says which machines do; sample: true plays the machine\'s sample instead); returns the same report as state. '
      + '"toolpath": check a cutting program on the plasma (or laser: machine) table — program (the G-code text) or path (a .nc / .cnc file on this PC): parts, pierces, cut and rapid lengths, times and the program checks (what could not be read, on the sheet, holes first, rapids over cut parts ...); lines the reader skipped or read its own way are listed by number in reading {lines, notes}; text with no moves is refused. '
      + '"seek": move the open simulation to a time (seconds) or its step (step: 1 = the first). "flow": play a piece through every machine on its way (it plays on screen; state shows where it is). "stop": close the simulation (and stop a flow). '
      + 'The floor layout is the user\'s (they drag machines): "add_machine" (type, x, y), "move_machine" (machine, x, y in inches from the floor\'s front-left corner, rot degrees), "remove_machine" (machine) only when he asks; each is undoable there (Ctrl+Z in SHOP); a machine never stands on another or off the floor (refused).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['state', 'open', 'close', 'simulate', 'toolpath', 'seek', 'flow', 'stop', 'add_machine', 'move_machine', 'remove_machine'] },
        machine: { type: 'string', description: 'A machine on the floor: its id (state lists them), its type (the first of that type) or its name ("Press brake").' },
        piece: { type: 'string', description: 'simulate / flow: a design piece (a body name or id).' },
        sample: { type: 'boolean', description: 'simulate: play the machine\'s sample when it does not work the piece given (default false: refused, so a sample\'s checks are never taken for the piece\'s).' },
        program: { type: 'string', description: 'toolpath: the cutting program\'s text (G-code).' },
        path: { type: 'string', description: 'toolpath: an absolute path of a program file on this PC.' },
        time: { type: 'number', description: 'seek: seconds from the start.' },
        step: { type: 'number', description: 'seek: a step (1 = the first): a part, a bend, a station, a seam ...' },
        type: { type: 'string', description: 'add_machine: the machine type.' },
        x: { type: 'number' }, y: { type: 'number' }, rot: { type: 'number', description: 'move_machine: 0, 90, 180 or 270.' },
      },
    },
  },
  {
    name: 'takeoff',
    description: 'The TAKEOFF workspace: a takeoff (what the takeoff engine read off an HVAC drawing set: duct runs with their sizes and heights, VAV boxes, diffusers and grilles with their flex, rooftop units, rooms and schedules) rebuilt in 3D item by item over the sheet it was read from, shop-real (joints, elbows, transitions, caps, spin-ins, boxes, units on curbs), and checked as each item lands: connections (open ends, taps that miss their main, boxes and diffusers not fed), the ceiling (duct below the ceiling or into the structure), separate duct lines crashing into each other, air flow (a box against its diffusers, air speed in each duct), counts against the schedules. To read a drawing set (a PDF) into a takeoff first, use the almosttakeoff tool. '
      + 'UNITS: the takeoff JSON\'s plan points (pts, xy of boxes and diffusers, rooms) and its heights (zs, the duct\'s middle) are in FEET; every point, distance, length and height you give an edit, and every position an answer gives (from_in, to_in, at_in, z, at_inches, new_end_in), is in INCHES - a plan point [34, 40] feet is [408, 480] inches. '
      + 'action "state" (default): the takeoff, its sheet, how many items are read and built, the problems tally (errors, warnings, notes) and the reading order (each item read or not, its worst problem). "problems": what the checks found (kind, severity error / warning / note, text, detail, the items, where in inches). "open": show the workspace; "close": back to DESIGN (the takeoff stays). '
      + '"load": a takeoff — path (a .json on this PC) or takeoff (the JSON: the engine\'s job.json v0 or a design takeoff with run geometry); it replaces the takeoff in the design (undoable) and starts reading it on screen (it plays by default, so the first answers cover only the items read so far: state and load say how many are read of how many (read_note), problems says complete: false until all are read, and {"action": "all"} reads the rest now; pieces and edit on an item not read yet are refused with the same call; play: false leaves it unread); a new takeoff takes the old takeoff\'s sheet out unless it names the same sheet; its sheet PDF next to the file (the takeoff\'s sheet file or <sheet name>.pdf) is put under it, and a sheet under it that is another page of its drawing set is turned to its page (sheet_note says what was done). '
      + '"add": the engine read more — part: a piece of a takeoff in either shape (runs, vavs, terminals, collars, rooms, schedules ...); it goes on the end of the reading order, is built at once and checked; returns the items added (replaced lists the ones that were in the takeoff already; notes says what is wrong in the part, such as a box tag that is not there) and the problems about them; a part that adds nothing is refused with what was wrong (rooms and schedules come only with load; a run needs 2 or more points). '
      + '"sheet": the drawing under the takeoff — path (a .pdf on this PC), page (1-based; a drawing set needs it unless the takeoff names its page); when the takeoff does not give them: scale (as the sheet writes it, 1/8" = 1\'-0") or pt_per_ft, origin_pt [x, y] (where the takeoff\'s 0,0 sits on the page, in points, y up), rotation_deg. '
      + '"play", "pause", "step" (count items, default 1), "all", "restart", "seek" (count: items read); speed 1, 4 or 16 items a second. "csv": write the takeoff list (path, overwrite). "ifc" (0.93.0, TAKEOFF > BUILD > SEND > Export IFC...): write what is built as an IFC4 model for coordination tools (path, overwrite): each straight cut at its joints (its piece number as its Tag when the shop drawing numbers it), each fitting, damper, box, air device, unit, flex and hanger with its true shape, in its system and on its level; units "mm" (default) or "ft", level (its name), level_elevation (its floor above the project\'s zero), offset [x, y, z] inches and angle (degrees counter-clockwise) where the plan lands in the project, include (the groups: duct, fittings, accessories, devices, boxes, units, flex, hangers), quantities (default true: the buildingSMART base quantities on each duct segment and fitting - length, cross-section areas, outer surface area and weight from the gauge, each left out when the takeoff has no number for it), schema (0.104.0: "IFC4", the default, or "IFC4X3_ADD2" for IFC 4.3), ports (0.104.0, default true: each piece\'s openings written as ports and the ones that meet joined, so a viewer can follow the duct from piece to piece) - each the design\'s Export IFC choice unless given, for this file only; the answer gives the elements written by group, the schema, and with ports the port_count, the connections and the open_ports (openings that meet nothing: duct ends, risers, taps on existing duct). "pressure" (0.104.0, CHECK > AIR > Pressure Drop...): the loss through each system as built - systems [{system, source, cfm, in_wg (to the farthest device), critical, path (piece by piece: size, cfm, fpm, feet, friction_in_wg, fittings_in_wg, in_wg, and each fitting on it with its c, where the c came from, method, verify, in_wg), devices}], the air (altitude_ft, temp_f, density_kg_m3) and fittings ("formulas", every coefficient a calculated figure to verify, or "rounded"); it only reads. "air" (0.104.0): sets the job\'s altitude_ft (feet above sea level), temp_f (degrees F), fittings ("formulas" or "rounded") and, for make-up air\'s heat, winter_outdoor_f and indoor_f, null clears one, one undo step, and answers as "pressure" does. "zones" (0.104.0, CHECK > AIR > Make-Up Air...): lists the zones, the groups of the takeoff\'s room numbers the person made ([{id, name, rooms, makeup_pct}], with the takeoff\'s rooms), or with zones [{name, rooms, makeup_pct}] replaces them all (one undo step; [] takes them out; a room the takeoff does not have is refused; makeup_pct blank is 100, balanced); nothing is guessed into zones, so make one only for what the person told you. "makeup" (0.104.0): each zone\'s exhaust (exhaust devices in its rooms and fans that serve it) against its make-up air (devices fed from a make-up unit and a unit that serves it): exhaust_cfm, makeup_cfm, wanted_cfm, net_cfm, difference_cfm, band_cfm (Preferences > Takeoff Standards), result (ok, short, over, none, empty), heat_btuh once winter_outdoor_f and indoor_f are set, and the items counted; it only reads. "rated_walls" (0.104.0, CHECK > COORDINATE > Rated Walls): the walls the Rated walls check looks at - the loaded models\' walls that have a FireRating and the walls marked by hand ([{id, source, where, rating, minutes, kind (fire, smoke or both), ducts_without_damper}], a hand mark with a, b, thickness_in, bottom_in, top_in) - and the crossings: a duct line through a rated wall with no damper of the wall\'s kind (line, wall, needs, at_inches, through_inches); with walls [{id, a: [x, y], b: [x, y], rating, kind, thickness_in, bottom_in, top_in}] it replaces the walls marked by hand (inches on the sheet; one undo step; [] takes them out), so mark only walls the person told you are rated. "fix_rated" (key: the key of a problems row of kind rated, which carries it with fix "fix_rated"): puts in the damper that row offers (a fire damper, a smoke damper or the combination one, in its line where the wall is; one undo step; refused in words when the wall is at a fitting). The check kind is "rated" in problems and kinds. "remove": take the takeoff and its sheet out of the design (undoable; only when the user asks). '
      + 'Heights: a takeoff opens with its duct lines\' heights worked out (tight under the structure; where two cross, the smaller drops under the bigger with a pair of offsets; heights the takeoff gives or set by hand stay). "heights": work them out again (ceiling, structure: inches or text like 9\'-6"; keep). The same values again change nothing and the answer says so. '
      + 'Editing fitting by fitting (each one undo step; the ducts on each side stay connected and AlmostCAD\'s heights are worked out again round it): "pieces" (item; choices: true lists each piece\'s fitting_choices, otherwise only a fitting_choice_count) lists an item\'s pieces with their ref; "edit" (op, pieces, and what the op needs): delete, move (distance), copy (whole lines, distance), size (size; which a/b for a transition; { terminal, part: "runout" } sizes a diffuser\'s runout, its neck), length, angle, elbow_type, offset_angle, elevation (value inches or text like 9\'-6", at), release_heights (AlmostCAD sets them again), split (point), extend (which, points), branch (point, points, size), system (the lines are renamed for their system: renamed says SA-B is RA-B now), fitting (one piece, type: one of its fitting_choices - the AlmostCAM fitting it is sent as, e.g. a gored offset, an octagonal elbow, a cap with a hole; params optional), fitting_value (one piece, key from its fitting_values (with or without fit.; any other key is refused) or "len" for an accessory\'s length, value; null puts AlmostCAM\'s tile value back), accessory (a straight, point; type: a damper, an access door, a splitter or a fire damper of its shape, default its damper; length optional, default the takeoff standards). '
      + 'Replacing a fitting: replace (pieces: one tap { run, kind: "collar", which } with type "tee" - its main is cut there, the part after it a line of its own; or one tee { run, kind: "tee", which } with type "tap" - the duct running straight through it is one line again). '
      + 'Scope tags (the words the shop sorts by, sent to AlmostCAM with every piece): scope (key drawing, floor, system, change_order, user1 or user2; value the words - required: "" takes the tag off, no value is refused; pieces: any of the items\' references - a fitting tags its whole line; several pieces set them all at once). "pieces" answers each item\'s scope; the drawing starts as the sheet it was read from. '
      + 'What an edit answers: made (the duct lines it made), gone (lines) and gone_items (every item that left: boxes, diffusers and units too), pieces_changed (the lines whose pieces were added, taken out or renumbered: list their pieces again before you use a ref of theirs), renamed ({ old: new }), landed (where a point you gave landed on its duct, in inches; a point more than half the duct\'s width plus 6 inches off it is refused), moved (connect: which line\'s end leg turned, by how many degrees, and its new end point in inches; a box or diffuser that moved), changed (what an edit that makes no new line did: a flex, a cap, a connection) and copy_ends_open (a copied tap\'s open start, with the connect call that taps it again). '
      + 'Every edit is checked by the fitting model: one that would join two systems, tap a line onto itself or put a tap\'s collar into a fitting is refused, and the error says why. '
      + 'Other trades\' models (0.94.0, TAKEOFF > CHECK > COORDINATE): "load_model" (path: an IFC .ifc or Revit .rvt model on this PC - architecture, structure, piping, fire protection, electrical) loads it in see-through, placed by the design\'s Export IFC placement (the takeoff\'s plan turned by its angle and moved by its offset, on its level\'s elevation; TAKEOFF > CHECK > COORDINATE > Model Placement... sets it), each element in a trade: structure, architecture, piping, fire, electrical, mechanical (another drawing of the duct: put away at first), other; the same path again reads it again in place; (0.101.0) a Revit model\'s ducts, which the Revit reader writes as boxes, are drawn at their Revit size where the file places their connectors (the answer\'s revit_ducts: at_revit_size, box_only, and own_size when the file\'s saved Width, Height and Diameter gave the sizes (0.101.1); revit_note when they could not be read). "models" lists them (elements by trade, what is shown, the storeys, revit_ducts, the placement). "show_model" (model; shown, trades { trade: true | false }) shows or puts away a model or its trades - what is put away is not checked. "remove_model" (model). "clash_check" (clearance optional, kept with the design) checks the duct against what is shown: each clash with its key, its text, kind hit (depth_in into the element, inside: the duct runs inside it) / near (gap_in, within the clearance) / accepted, the duct item, where (at_in) and the element (name, what it is, its IFC class, trade, GlobalId); also in "problems" as kind trades. "accept_clash" (key; accepted: false checks it again) keeps a clash that is fine as it is as a note. '
      + '(0.105.0) The design\'s building (the building tool) is the first model in "models" ("Building: <name>", id "building": show_model and clash_check take it like any model; remove_model does not - it is the building tool\'s) and Clash Check and Rated Walls see its walls, a wall\'s FireRating included. The building tool\'s to_takeoff puts the building\'s rooms (their real outlines, names, numbers and ceiling heights) in the takeoff\'s rooms; the ceiling check then goes by the ceiling of the room each piece is in (rooms with none keep the job\'s ceiling; the heights solver still uses the one ceiling; not when Heights\' No ceiling is ticked). '
      + 'Hangers (0.91.0, TAKEOFF > MODIFY > HANGERS): "layout_hangers" lays the duct hangers out on every built duct line (item: one line, "run:SA-1"), at the shop\'s spacing (Preferences > Takeoff Standards > Hangers; the spec\'s where it is tighter), within 2 ft of each elbow and 4 ft of each branch, sized by SMACNA Tables 5-1 to 5-4 with rods up to the structure; the hangers placed by hand are kept, and a line edited afterwards is laid out again by itself. "hangers" lists them (item: one line\'s): hanger (H-1...), line, along_in, duct, type (trapeze / band / strap), rods (diameter, length_in), trapeze member and cut, load_lb, spacing_in and where it came from, special (past SMACNA\'s tables: sized by special analysis), with the rules and the hanger problems. "add_hanger" (item, and point [x, y] inches on the line or value inches along it from its start), "move_hanger" (key "H-3", value inches along its line) and "delete_hanger" (key). The checks (kind hangers) flag a gap past the spacing, an elbow or branch with no hanger near, a line with none and a rod that runs through another duct. Each is one undo step. '
      + 'Connecting (a run\'s ends are its connectors; pieces: one piece at that end - a cap, a tap, a riser / drop - or the whole line with which): connect (to: { run, point } taps onto that duct\'s side along the end\'s own line, { run, which } joins two ends into one line, { vav, side: "in" | "out" } into a box, { terminal } flex to a diffuser or a drop to a grille, { equipment }), disconnect (one end named: that end is left open; else every piece lets go of what it is on - a line both its ends, a box its ducts, an air device its flex, the runout kept - nothing deleted), end (type: cap, open, riser, drop), elbow (on a capped or open end: value degrees, plus turns left looking out of the end, or "up" / "down"; length of the stub after it optional), tee (a straight, point, side "left" | "right" (nothing else is taken), angle 90 a tee or a tap / 45 a Y, value "top" | "bottom" (or degrees round a round duct: 0 top, 90 left, 180 bottom, 270 right) to leave the duct\'s top or bottom instead of its side, size optional, type optional: tee_rect, round_tee, rect_y_branch, round_y_branch, shoe_tap...), tap_face (a tap collar or its branch, value "top" | "bottom" | "side" or degrees round a round main: which face of its main the tap leaves; the branch\'s heights follow), vert_rise (a round run or its straight: the vertical offset drawn as \")(\" - value its rise in inches, null to leave it to check (the placeholder is one duct diameter, listed in problems), direction up or down, index which offset; the same as PROPERTIES > Offset rise and Offset direction), vert_add (a round straight, point, optional value and direction (default down): a vertical offset there), vert_remove (a run, index: takes one off), transition (a straight, point, size after), offset (a straight, point, value inches up, minus down), flex (an air device { terminal }, to: { run, point } or { run, which }), rotate (angle degrees, plus counter-clockwise from above; pivot [x, y], default the middle of the pieces; an elbow alone swings the duct after it, a tap alone swings its branch), duct (no pieces: points, size, system, value its middle height or none for AlmostCAD to set it, from / to as connect\'s to). "save": write the takeoff with its edits (path, overwrite) to open again.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['state', 'problems', 'open', 'close', 'load', 'add', 'sheet', 'play', 'pause', 'step', 'all', 'restart', 'seek', 'csv', 'ifc', 'remove', 'pieces', 'edit', 'heights', 'save', 'hangers', 'layout_hangers', 'add_hanger', 'move_hanger', 'delete_hanger', 'load_model', 'models', 'show_model', 'remove_model', 'clash_check', 'accept_clash', 'pressure', 'air', 'zones', 'makeup', 'rated_walls', 'fix_rated'] },
        item: { type: 'string', description: 'pieces: the item ("run:SA-1", "vav:VAV-1", "terminal:D1"); hangers / layout_hangers / add_hanger: the duct line ("run:SA-1").' },
        choices: { type: 'boolean', description: 'pieces: list each piece\'s fitting_choices (default: only how many there are, fitting_choice_count).' },
        op: { type: 'string', enum: ['delete', 'move', 'copy', 'size', 'length', 'angle', 'elbow_type', 'offset_angle', 'elevation', 'release_heights', 'split', 'extend', 'branch', 'system', 'scope', 'fitting', 'fitting_value', 'accessory', 'connect', 'disconnect', 'end', 'elbow', 'tee', 'tap_face', 'vert_rise', 'vert_add', 'vert_remove', 'transition', 'offset', 'flex', 'rotate', 'duct', 'replace'], description: 'edit: what to do to the pieces.' },
        to: { type: 'object', description: 'edit connect / flex / duct: what it connects to: { run, point: [x, y] inches }, { run, which }, { vav, side }, { terminal } or { equipment }.' },
        from: { type: 'object', description: 'edit duct: what its first point connects to (as to; a duct\'s free end: the new duct carries that line on).' },
        direction: { type: 'string', enum: ['up', 'down'], description: 'edit vert_rise / vert_add: which way the vertical offset steps (default down).' },
        index: { type: 'number', description: 'edit vert_rise / vert_remove: which vertical offset of the line, 1 for the first (default 1).' },
        side: { type: 'string', enum: ['left', 'right'], description: 'edit tee: which side of the straight (looking along its run from its start); left or right only.' },
        altitude_ft: { type: ['number', 'null'], description: 'air: feet above sea level (blank = sea level); null clears it.' },
        temp_f: { type: ['number', 'null'], description: 'air: the air\'s temperature in degrees F (blank = 68); null clears it.' },
        winter_outdoor_f: { type: ['number', 'null'], description: 'air: the winter outdoor design temperature in degrees F, for make-up air\'s heat; null clears it.' },
        indoor_f: { type: ['number', 'null'], description: 'air: the indoor design temperature in degrees F, for make-up air\'s heat; null clears it.' },
        walls: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, a: { type: 'array', items: { type: 'number' } }, b: { type: 'array', items: { type: 'number' } }, rating: { type: 'string' }, kind: { type: 'string', enum: ['fire', 'smoke', 'both'] }, thickness_in: { type: 'number' }, bottom_in: { type: 'number' }, top_in: { type: 'number' } }, required: ['a', 'b'] }, description: 'rated_walls: replaces every wall marked by hand with these (a and b are the wall\'s two ends [x, y] in inches on the sheet; rating like "1 HR"; kind fire, smoke or both); [] takes them all out; leave it out to list the walls.' },
        zones: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, rooms: { type: 'array', items: { type: 'string' } }, makeup_pct: { type: ['number', 'null'] } }, required: ['name', 'rooms'] }, description: 'zones: replaces every zone with these (a group of the takeoff\'s room numbers; makeup_pct of the exhaust, blank = 100); [] takes them all out; leave it out to list them.' },
        fittings: { type: ['string', 'null'], enum: ['formulas', 'rounded', null], description: 'air: how Pressure Drop takes fitting losses: formulas (each worked out from its size, turn and flow; verify) or rounded (one figure a kind of fitting, as before 0.104.0).' },
        angle: { type: 'number', description: 'edit tee: degrees off the main (90 tee / tap, 45 Y); rotate: degrees, plus counter-clockwise from above; ifc: degrees the plan turns in the project, counter-clockwise from above.' },
        pivot: { type: 'array', items: { type: 'number' }, description: 'edit rotate: [x, y] in inches in plan it turns about.' },
        type: { type: 'string', description: 'edit fitting: the AlmostCAM fitting (from the piece\'s fitting_choices); accessory: damper_sleeve_rect, damper_box_rect, straight_access_door, straight_splitter, round_damper, saddle_access_panel, oval_damper or fire_damper (by the duct\'s shape).' },
        key: { type: 'string', description: 'edit fitting_value: the value\'s key (fitting_values), or "len"; edit scope: drawing, floor, system, change_order, user1 or user2; move_hanger / delete_hanger: the hanger ("H-3", or its id); fix_rated: the key of a Rated walls problem.' },
        params: { type: 'object', description: 'edit fitting: the fitting\'s own values { "fit.key": value } (optional; keys the fitting does not have are refused).' },
        length: { type: 'number', description: 'edit accessory: its length along the duct, inches (default from the takeoff standards).' },
        pieces: { type: 'array', items: { type: 'object' }, description: 'edit: the references to edit, as "pieces" lists them (a piece\'s ref, or the item\'s whole: { run, kind: "line" }, { vav }, { terminal, part: "device" }).' },
        size: { type: 'string', description: 'edit size / branch / tee / transition / duct: 16x12, 10Ø, 36x28 FO (inches).' },
        distance: { type: 'array', items: { type: 'number' }, description: 'edit move / copy: [dx, dy, dz] inches.' },
        value: { description: 'edit length (inches), angle / offset_angle (degrees), elevation (inches above the floor, or text like 9\'-6"), offset (inches up, minus down), elbow_type ("radius" | "mitered"), scope (required: the tag\'s words, at most 60 characters; "" takes the item\'s own tag off); add_hanger / move_hanger: inches along the duct line from its start.', anyOf: [{ type: 'number' }, { type: 'string' }] },
        at: { type: 'string', enum: ['bottom', 'top', 'middle'], description: 'edit elevation: which part of the duct the value is (default bottom).' },
        point: { type: 'array', items: { type: 'number' }, description: 'edit split / branch / tee / transition / offset / accessory: [x, y] in INCHES in plan, on the straight (taken onto it; the answer says where it landed; more than half its width plus 6 inches off is refused); add_hanger: [x, y] inches on the duct line.' },
        points: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: 'edit extend / branch: where the duct runs, [[x, y], ...] inches.' },
        which: { type: 'string', enum: ['start', 'end', 'a', 'b'], description: 'edit extend: the end to draw from; size of a transition: "a" before it, "b" after it.' },
        system: { type: 'string', enum: ['SA', 'RA', 'EA', 'OA', 'TA'], description: 'edit system.' },
        ceiling: { description: 'heights: the ceiling above the floor (inches, or text like 9\'-6").', anyOf: [{ type: 'number' }, { type: 'string' }] },
        structure: { description: 'heights: the bottom of the structure above the floor (inches, or text like 13\'-6").', anyOf: [{ type: 'number' }, { type: 'string' }] },
        keep: { type: 'boolean', description: 'heights: keep the heights set by hand (default true).' },
        path: { type: 'string', description: 'load: a takeoff .json; sheet: a .pdf; csv / ifc / save: the file to write. An absolute path on this PC.' },
        units: { type: 'string', enum: ['mm', 'ft'], description: 'ifc: the file\'s length unit (default the design\'s Export IFC choice, millimeters at first).' },
        include: { type: 'array', items: { type: 'string', enum: ['duct', 'fittings', 'accessories', 'devices', 'boxes', 'units', 'flex', 'hangers'] }, description: 'ifc: what goes in the file (default the design\'s Export IFC choice, all at first).' },
        schema: { type: 'string', enum: ['IFC4', 'IFC4X3_ADD2'], description: 'ifc: the schema the file is written in: IFC4 (IFC 4, the default) or IFC4X3_ADD2 (IFC 4.3).' },
        ports: { type: 'boolean', description: 'ifc: write each piece\'s openings as ports and join the ones that meet (default the design\'s Export IFC choice, on at first).' },
        quantities: { type: 'boolean', description: 'ifc: write base quantities (Qto_DuctSegmentBaseQuantities / Qto_DuctFittingBaseQuantities) on each duct segment and fitting (default the design\'s Export IFC choice, on at first).' },
        offset: { type: 'array', items: { type: 'number' }, description: 'ifc: [x, y] or [x, y, z] inches the takeoff\'s plan moves by in the project\'s coordinates, after it turns by angle.' },
        level: { type: 'string', description: 'ifc: the level (IFC storey) the duct goes on, such as "Level 2".' },
        level_elevation: { description: 'ifc: the level\'s floor above the project\'s zero (inches, or text like 14\'-0"); the takeoff\'s heights are over it.', anyOf: [{ type: 'number' }, { type: 'string' }] },
        model: { type: 'string', description: 'show_model / remove_model: the model (its id or its name, as models lists them; the one loaded when there is one).' },
        shown: { type: 'boolean', description: 'show_model: the whole model shown (true) or put away (false); what is put away is not checked.' },
        trades: { type: 'object', additionalProperties: { type: 'boolean' }, description: 'show_model: trades shown (true) or put away (false): structure, architecture, piping, fire, electrical, mechanical, other.' },
        clearance: { description: 'clash_check: room kept clear round the duct (inches, or text like 2"; the design keeps it); what comes closer is listed to check. 0 lists only what the duct hits.', anyOf: [{ type: 'number' }, { type: 'string' }] },
        accepted: { type: 'boolean', description: 'accept_clash: true (default) the clash is fine as it is - a note from now on; false checks it again.' },
        takeoff: { description: 'load: the takeoff itself (an object, or its JSON text).', anyOf: [{ type: 'object' }, { type: 'string' }] },
        part: { description: 'add: what the engine just read (an object, or its JSON text).', anyOf: [{ type: 'object' }, { type: 'string' }] },
        play: { type: 'boolean', description: 'load: start reading it (default true: the first answers cover only the items read so far; "all" reads the rest).' },
        page: { type: 'number', description: 'sheet: the page of the PDF (1 = the first).' },
        scale: { type: 'string', description: 'sheet: the sheet\'s scale, e.g. 1/8" = 1\'-0".' },
        pt_per_ft: { type: 'number', description: 'sheet: points of paper per foot (9 at 1/8" = 1\'-0").' },
        origin_pt: { type: 'array', items: { type: 'number' }, description: 'sheet: [x, y] in page points where the takeoff\'s plan 0,0 sits.' },
        rotation_deg: { type: 'number', description: 'sheet: the plan\'s x axis on the page, degrees counter-clockwise.' },
        count: { type: 'number', description: 'step: items to read (default 1); seek: items read.' },
        speed: { type: 'number', description: 'Items a second while it plays: 1, 4 or 16.' },
        kinds: { type: 'array', items: { type: 'string', enum: ['connection', 'ceiling', 'clash', 'trades', 'airflow', 'count', 'hangers', 'makeup', 'rated'] }, description: 'problems: only these kinds (trades: the duct against the other trades\' models loaded in).' },
        overwrite: { type: 'boolean', description: 'csv / ifc / save: replace an existing file (default false: refused).' },
      },
    },
  },
  {
    name: 'building',
    description: 'The BUILDING workspace: an architect\'s model (an IFC .ifc or a Revit .rvt file) read as real elements - walls, doors, windows, floors, ceilings, roofs, stairs, columns, beams, rooms, levels and grid lines - plus shapes for what could not be built (curtain walls, railings, furniture, cased openings), kept inside the design, shown in 3D and in a plan of each level, and clicked for what each one is. The takeoff can then use its rooms. '
      + 'UNITS: every length you give and every length an answer gives is in INCHES (an elevation, a cut, a ceiling), areas in square feet. '
      + 'action "state" (default): whether a building is open, its name, file and schema, what was read (summary), its levels, and the view (mode, level, cut_in, what is shown). "open": with path (an IFC .ifc or Revit .rvt on this PC) reads the file and replaces the building in the design (one undo step; it takes a few seconds, minutes for a big file; the answer gives the counts of real elements and shapes); without path it returns the state of the open building (an error when none is open). A .rvt file gives only what its reader finds in it (often little: have the person export an IFC (.ifc) file from Revit). "close": back to DESIGN (the building stays). "remove": take the building out of the design (undoable; only when the user asks). "reload": read its file again from where it was (shapes kept as boxes come back as they are). '
      + '"levels": each level (name, elevation_in, rooms, elements). "counts": what came in real and as shapes by kind (kinds), the categories you can show or put away (categories: what, label, count, shown) and what was worked out while reading (notes). '
      + '"list": the elements, filtered by kind (wall, door, window, floor, ceiling, roof, stair, column, beam, room, grid, curtainwall, railing, furniture, opening, structure, other), level (its name), real (true: real elements; false: shapes), text (found in a name, mark, type, tag or IFC class), 100 at a time (limit up to 500, offset): each with its id, kind, name, mark, type, IFC class and level. "element" (id from list): every property as the PROPERTIES panel shows it (a wall\'s type, thickness, height, fire rating, level, length and material; a door\'s mark, size, sill and host wall; a room\'s number, name, area and ceiling with where it came from), the file\'s property sets and quantities, and notes (why a shape stayed a shape). '
      + '"rooms" (level optional): each room with its number, name, level, area_sq_ft, ceiling_in (above its own level\'s floor) and ceiling_from (ceiling: a ceiling over it; finish-ceiling-height; room-height; room-body: its own body; next-level: only assumed from the floor-to-floor height; none), ceiling_note (where it came from, in words) and corners (how many); outline: true adds outline_in, the corners in inches. '
      + '"view": mode "3d" or "plan", level (its name: a plan of it), cut (how far above its floor the plan is cut, 4\'-0" to start). "show": what (rooms, grid, shapes, or a category from counts such as wall or shape:IfcRailing) and shown true or false (one undo step). '
      + '"to_takeoff" (TAKEOFF > CHECK > COORDINATE > Use Rooms in Takeoff): puts the building\'s rooms - real outlines, names, numbers and ceiling heights - in the open takeoff\'s rooms, merged by number, one undo step: the building\'s level that matches the takeoff is found by its Export IFC elevation or its name, or you give level (needed when the takeoff gives neither an elevation nor a name that matches one level and the rooms are on several levels); the outlines go through the same Model Placement the loaded models use (TAKEOFF > CHECK > COORDINATE > Model Placement sets it, a takeoff opened from an IFC model is lined up already); rooms beyond the takeoff\'s plan and rooms with no number are left out; a room with no ceiling in the model (next-level is only assumed) keeps the job\'s ceiling. The answer says how many rooms matched by number, were added and were left out. '
      + '"export": write every element as a CSV list (path, overwrite). '
      + 'DRAWING (inches, each action one undo step; the answer names the new ids in ids and elements, and building.counts; a refusal says the fix and changes nothing; a drawn element and a real element of the architect\'s file are edited and deleted alike; walls, floors, ceilings, roofs, stairs and grid lines are also moved and copied (doors and windows go with their wall; a room is found again from its walls, so it is not moved or copied by itself); a shape from the file cannot be edited, moved, copied or deleted by this tool): '
      + '"new" (name, optional levels [{name, elevation_in}]; default Level 1 at 0\'-0" and Level 2 at 10\'-0") starts a building with the starter wall, door, window, floor and ceiling types; refused while a building is open unless replace is true (it replaces the building: one undo step brings it back). '
      + '"add_level" (name, elevation_in). "add_grid" (a, b: the two ends [x, y]; label; level). '
      + '"add_wall" (points: [[x, y], ...] in inches; chain true by default: the points are one run of walls, closed true joins the last to the first, chain false: each pair of points is a wall; type: a wall type by name or id, default the 3 5/8" stud partition; height_in, or top_level (and top_offset_in) - by default the wall runs up to the level above, base_offset_in; thickness_in; location_line center / left_face / right_face: the drawn line is the wall\'s centre or its left or right face, seen from the first point to the next; fire_rating such as "2 HR"; level). '
      + '"add_door" / "add_window" (host: a wall\'s id; at_in: where its centre sits along the wall from its first end, or at: [x, y] a point on the wall; type, mark, width_in, height_in, sill_in, swing left / right / double (doors), flip, fire_rating (doors)). '
      + '"add_floor" / "add_ceiling" (room: a room\'s id, or outline: [[x, y], ...]; type, thickness_in (floor), height_in (ceiling, default 9\'-0")). "add_roof" (outline, rise_per_12 default 3, direction_deg the way it rises, 90 = north; thickness_in). '
      + '"add_room" (point: [x, y] inside closed walls; number, default the next free one on the level (101, 201); name, default Room; the walls must close: the refusal says where the gap is). "add_stair" (from, to: [x, y] the foot and the top; width_in default 42; the level above must exist). '
      + '"edit" (id, then what changes: a wall\'s type, thickness_in, height_in or top_level, location_line, fire_rating; a door or window\'s mark, width_in, height_in, sill_in, swing, flip, fire_rating, type; a room\'s number and name; a roof\'s rise_per_12 and direction_deg; a floor or ceiling\'s type, thickness_in, height_in). '
      + '"move" (ids, dx_in, dy_in; a wall takes its doors and windows along; disjoin true cuts the walls it joined) and "copy" (ids, dx_in, dy_in, count 1 to 20, each one further along) - the engine moves nothing by turning: nothing is rotated; "delete" (ids; cascade true by default takes a wall\'s doors and windows with it, false refuses while any hang on it). '
      + '"types" (kind optional: wall, door, window, floor, ceiling): the types with their sizes and fire ratings in inches. "add_type" (kind, name, from: a type to start from, thickness_in, width_in, height_in, sill_in, fire_rating, swing). '
      + '"export_ifc" (path ending .ifc, overwrite, project_name, project_number): the building - drawn and opened - as an IFC 4.3 file in millimeters; shapes from an architect\'s file are drawn there as boxes and not written (the answer says how many). '
      + '"picture" (mode 3d or plan, level, width, height; default what BUILDING shows): a PNG of the building fitted to the picture with room tags, door and window marks and grid labels drawn into it - the same as snapshot with target "building". '
      + 'TAKEOFF reads the drawn building as it reads an opened one: to_takeoff takes drawn rooms and ceilings, Rated Walls and Clash Check see drawn walls and their fire ratings; when the building changes after to_takeoff the takeoff tool says "The building changed: use rooms again" and nothing is rewritten until to_takeoff runs again.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['state', 'open', 'close', 'remove', 'levels', 'list', 'element', 'rooms', 'view', 'show', 'counts', 'to_takeoff', 'export', 'reload', 'new', 'add_level', 'add_grid', 'add_wall', 'add_door', 'add_window', 'add_floor', 'add_ceiling', 'add_roof', 'add_room', 'add_stair', 'edit', 'move', 'copy', 'delete', 'types', 'add_type', 'export_ifc', 'picture'] },
        path: { type: 'string', description: 'open: the architect\'s model, an IFC (.ifc) or Revit (.rvt) file on this PC; export: the CSV file to write; export_ifc: the IFC file to write.' },
        overwrite: { type: 'boolean', description: 'export / export_ifc: replace an existing file (default false: refused).' },
        replace: { type: 'boolean', description: 'new: replace the building that is open (default false: refused).' },
        levels: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, elevation_in: { anyOf: [{ type: 'number' }, { type: 'string' }] } }, required: ['name', 'elevation_in'] }, description: 'new: the levels (default Level 1 at 0 and Level 2 at 10\'-0").' },
        name: { type: 'string', description: 'new: the building\'s name; add_level / add_type: the level\'s or type\'s name; add_room / edit: the room\'s name.' },
        elevation_in: { anyOf: [{ type: 'number' }, { type: 'string' }], description: 'add_level: the floor\'s height above zero (inches or text like 20\'-0").' },
        points: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }, description: 'add_wall: the corners [x, y] in inches.' },
        chain: { type: 'boolean', description: 'add_wall: true (default) the points are one run; false each pair is a wall.' },
        closed: { type: 'boolean', description: 'add_wall: join the last point to the first.' },
        type: { type: 'string', description: 'add_wall / add_door / add_window / add_floor / add_ceiling / edit: a type by name or id (types lists them).' },
        height_in: { anyOf: [{ type: 'number' }, { type: 'string' }], description: 'add_wall / add_door / add_window / add_ceiling / edit: a height in inches.' },
        thickness_in: { anyOf: [{ type: 'number' }, { type: 'string' }], description: 'add_wall / add_floor / add_roof / add_type / edit: a thickness in inches.' },
        width_in: { anyOf: [{ type: 'number' }, { type: 'string' }], description: 'add_door / add_window / add_stair / add_type / edit: a width in inches.' },
        sill_in: { anyOf: [{ type: 'number' }, { type: 'string' }], description: 'add_window / add_type / edit: the sill height in inches.' },
        top_level: { type: 'string', description: 'add_wall / edit: the level a wall runs up to (a level\'s name).' },
        top_offset_in: { anyOf: [{ type: 'number' }, { type: 'string' }], description: 'add_wall / edit: how far above (or below, negative) the top level the wall stops.' },
        offset_in: { anyOf: [{ type: 'number' }, { type: 'string' }], description: 'edit (a floor): how far above (or below, negative) its level the floor\'s top sits.' },
        base_offset_in: { anyOf: [{ type: 'number' }, { type: 'string' }], description: 'add_wall / edit: how far above its level the wall starts.' },
        location_line: { type: 'string', enum: ['center', 'left_face', 'right_face'], description: 'add_wall / edit: where the drawn line sits on the wall, seen from the first point to the next.' },
        fire_rating: { type: 'string', description: 'add_wall / add_door / add_type / edit: such as "1 HR" or "2 HR".' },
        host: { type: 'string', description: 'add_door / add_window: the wall\'s id.' },
        at_in: { anyOf: [{ type: 'number' }, { type: 'string' }], description: 'add_door / add_window: the centre\'s distance along the wall from its first end.' },
        at: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'add_door / add_window: [x, y] a point on the wall (instead of at_in).' },
        mark: { type: 'string', description: 'add_door / add_window / edit: the mark, such as "101".' },
        swing: { type: 'string', enum: ['left', 'right', 'double'], description: 'add_door / add_type / edit: the swing.' },
        flip: { type: 'boolean', description: 'add_door / add_window / edit: put it on the other side of the wall.' },
        room: { type: 'string', description: 'add_floor / add_ceiling: a room\'s id (rooms or list gives it).' },
        rise_per_12: { type: 'number', description: 'add_roof / edit: the roof\'s rise per 12 of run (default 3).' },
        direction_deg: { type: 'number', description: 'add_roof / edit: the way the roof rises, degrees counter-clockwise from east (90 = north).' },
        point: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'add_room: [x, y] inside closed walls.' },
        number: { type: 'string', description: 'add_room / edit: the room\'s number (default the next free one).' },
        from: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }], description: 'add_stair: [x, y] the foot; add_type: a type (name or id) to start from.' },
        to: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'add_stair: [x, y] the top.' },
        a: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'add_grid: one end [x, y].' },
        b: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'add_grid: the other end [x, y].' },
        label: { type: 'string', description: 'add_grid: the grid line\'s label, such as "A".' },
        ids: { type: 'array', items: { type: 'string' }, description: 'move / copy / delete: the elements (their ids).' },
        dx_in: { anyOf: [{ type: 'number' }, { type: 'string' }], description: 'move / copy: how far along x (east), inches.' },
        dy_in: { anyOf: [{ type: 'number' }, { type: 'string' }], description: 'move / copy: how far along y (north), inches.' },
        count: { type: 'integer', description: 'copy: how many copies (1 to 20).' },
        disjoin: { type: 'boolean', description: 'move: cut the walls loose from the ones they join.' },
        cascade: { type: 'boolean', description: 'delete: true (default) takes a wall\'s doors and windows with it.' },
        project_name: { type: 'string', description: 'export_ifc: the IFC project\'s name (default the design\'s).' },
        project_number: { type: 'string', description: 'export_ifc: the IFC project\'s number.' },
        width: { type: 'integer', description: 'picture: pixels (default 1024, max 2048).' },
        height: { type: 'integer', description: 'picture: pixels (default 768).' },
        kind: { type: 'string', enum: ['wall', 'door', 'window', 'floor', 'ceiling', 'roof', 'stair', 'column', 'beam', 'room', 'grid', 'curtainwall', 'railing', 'furniture', 'opening', 'structure', 'other'], description: 'list: only this kind; types / add_type: wall, door, window, floor or ceiling.' },
        level: { type: 'string', description: 'list / rooms / view / to_takeoff / picture and the add_ actions: a level\'s name (levels lists them; the add_ actions draw on the level of the plan BUILDING shows, else the first level; add_roof, the highest).' },
        text: { type: 'string', description: 'list: only elements with this text in their name, mark, type, tag or IFC class.' },
        real: { type: 'boolean', description: 'list: true = real elements only, false = shapes only.' },
        offset: { type: 'number', description: 'list: skip this many (paging).' },
        limit: { type: 'number', description: 'list: how many (default 100, up to 500).' },
        id: { type: 'string', description: 'element: the element\'s id (list gives it).' },
        outline: { anyOf: [{ type: 'boolean' }, { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } }], description: 'rooms: true includes each room\'s corners (inches); add_floor / add_ceiling / add_roof: the corners [x, y] of the outline.' },
        mode: { type: 'string', enum: ['3d', 'plan'], description: 'view / picture: the whole building in 3D, or a plan of a level.' },
        cut: { description: 'view: how far above the floor the plan is cut (inches, or text like 4\'-0").', anyOf: [{ type: 'number' }, { type: 'string' }] },
        what: { type: 'string', description: 'show: rooms, grid, shapes, or a category from counts (wall, door, ..., shape:IfcRailing).' },
        shown: { type: 'boolean', description: 'show: true to show, false to put away.' },
      },
      required: ['action'],
    },
  },
  // ------------------------------------------------------------------ files
  {
    name: 'document',
    description: 'AlmostCAD keeps several designs open at once, a tab each; every other tool acts on the active one (get_state\'s "document"; "documents" lists them all). new: start a new design in a tab of its own; open: open an .ac3d file (or an older .jdcad one) in a tab of its own (a file already open has its tab brought up instead, with already_open: true); a STEP, IGES, BREP, STL, OBJ or 3MF file opens as a new design holding it (an assembly\'s parts as components, a mesh as a mesh body), not saved until saved. The designs open stay open as they are (discard_unsaved is not needed for new / open). list: the open designs (id, name, file, unsaved_changes, active). switch: make another open design the active one, by "id" (from list), "path" or "name". close: close a design (default the active one; or by "id", "name" or its "path") with its drawing tabs; one with unsaved changes needs save: true (saved to its file, or to "path" when it has none) or discard_unsaved: true (only when the user said to throw the changes away); the last one closed leaves a new empty design. save: save the active design to its file (or to "path" = save as; a new design is saved as .ac3d). Only save when the user asks. compute_all (MODIFY > Compute All, Ctrl+B): every timeline step worked out again from the first; returns how many have a warning (yellow) or an error (red) and each one\'s message - a pick that is gone is named in words ("Fillet2: 1 of 6 edges is gone: ..."): edit_feature the step to pick it again. Versions (File > Version History): every save keeps the version it replaces in the design\'s versions folder (v1, v2 ...; the file holds the latest). versions: the design\'s versions newest first (version, latest, saved, by, description, milestone, milestone_name; default the active design, or "path"). open_version: open "version" (a number) in a tab of its own, read-only (named "<design> v7"; tools that change a design refuse it; the latest opens the design itself). milestone: star "version" (default the latest) with "milestone_name": a milestone is never pruned. promote_version (that version becomes the latest; the design as it is now is kept as a version) and delete_version (never the latest; cannot be undone) change the files: only when the user said so, with user_confirmed: true. save takes "description" (the version\'s words).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['new', 'open', 'save', 'compute_all', 'list', 'switch', 'close', 'versions', 'open_version', 'milestone', 'promote_version', 'delete_version'] },
        // --- 0.113.0 c114v --- version history
        version: { type: ['integer', 'string'], description: 'open_version / milestone / promote_version / delete_version: the version number (7 or "v7"; milestone: default the latest).' },
        description: { type: 'string', description: 'save (and close with save): the description kept with the version this save makes.' },
        milestone_name: { type: 'string', description: 'milestone: its name (default the version\'s description, else "v7").' },
        user_confirmed: { type: 'boolean', description: 'promote_version / delete_version: true only when the user said yes to it.' }, path: { type: 'string', description: 'Absolute path (open, save as; switch / close: the open design saved there; close with save: where to save one never saved).' },
        id: { type: 'string', description: 'switch / close: an open design\'s id, from list or get_state\'s documents.' },
        save: { type: 'boolean', description: 'close: save its unsaved changes first.' },
        discard_unsaved: { type: 'boolean', description: 'close: throw its unsaved changes away (only when the user said to). Accepted and not needed for new / open.' }, name: { type: 'string', description: 'Name for a new design; switch / close: an open design by its name.' },
        overwrite: { type: 'boolean', description: 'Save as over an existing file (default false: refused).' },
      },
      required: ['action'],
    },
  },
  {
    name: 'export',
    description: 'Write a file: step / iges / brep / stl / 3mf / obj (bodies, default all visible; iges and brep write solids only - mesh bodies go out as stl, obj or 3mf; iges is in inches or units mm, brep in millimeters; stl / 3mf / obj take units (mm default: the unit Insert Mesh reads an stl or obj in), refinement coarse / medium (default) / fine / custom with deviation (inches) and normal_deviation (degrees), stl_format binary / ascii, 3mf structure bodies / components), flat_dxf (a sheet metal body\'s flat pattern for the plasma table / laser: layers OUTER_PROFILES, INTERIOR_PROFILES, BEND_UP, BEND_DOWN, ETCH, TEXT; duplicate, overlapping and zero-length lines are cleaned up first and the answer\'s cleanup says what was removed and which edges are shared), sketch_dxf (one sketch), cut_list_csv (steel cut list), bom_csv (bill of materials), fab_package (the job folder for the shop: plasma DXFs of every sheet metal part and plate, bill of materials and cut list as CSV and PDF, every drawing as PDF, the STEP model, the AlmostCAM duct job and the fab check report; "path" is the folder to write it in), build_pdf (the build steps as 11 x 17 build sheets: a cover with the design pulled apart and the steps, the bill of materials, a page per step with its picture, parts and note), build_html (the build steps as one web page with the 3D model: opens offline on a phone or PC; turn, zoom, Back / Next). The build exports make the steps from the exploded view first when the design has none. "path" is an absolute path on this PC; an existing file is only replaced with overwrite: true.',
    inputSchema: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['step', 'iges', 'brep', 'stl', '3mf', 'obj', 'flat_dxf', 'sketch_dxf', 'cut_list_csv', 'bom_csv', 'fab_package', 'build_pdf', 'build_html'] },
        path: { type: 'string' },
        bodies: { type: 'array', items: { type: 'string' } },
        body: { type: 'string', description: 'flat_dxf: the sheet metal body, or a Flat Development (a flat surface body: its CUT outline and BEND lines as LINE / ARC / CIRCLE).' },
        sketch: { type: 'string', description: 'sketch_dxf: the sketch.' },
        units: { type: 'string', enum: ['in', 'mm', 'cm', 'm', 'ft'], description: 'flat_dxf and iges: in (default) or mm; stl / 3mf / obj: mm (default, what Insert Mesh reads them in), in, cm, m or ft.' },
        // --- 0.113.0 c114i --- mesh exports
        refinement: { type: 'string', enum: ['coarse', 'medium', 'fine', 'custom'], description: 'stl / 3mf / obj: how finely solids are cut into triangles (default medium: 0.002 in, 10 deg; coarse 0.01 in, 30 deg; fine 0.0005 in, 5 deg).' },
        deviation: { type: 'number', description: 'refinement custom: the most a triangle may stand off the true surface, inches.' },
        normal_deviation: { type: 'number', description: 'refinement custom: the most two neighbouring triangles may turn, degrees (default 10).' },
        stl_format: { type: 'string', enum: ['binary', 'ascii'], description: 'stl: binary (default) or ascii.' },
        structure: { type: 'string', enum: ['bodies', 'components'], description: '3mf: an object for each body (default) or each component as one object holding its bodies.' },
        bend_lines: { type: 'boolean', description: 'flat_dxf: bend lines on BEND_UP / BEND_DOWN layers (default: shop standard).' },
        bend_notes: { type: 'boolean', description: 'flat_dxf: UP/DN angle and radius notes on the TEXT layer (default: shop standard).' },
        part_mark: { type: 'boolean', description: 'flat_dxf: the part\'s name etched inside the blank on the ETCH layer (default: shop standard).' },
        bend_marks: { type: 'boolean', description: 'flat_dxf: scribe ticks at both ends of each bend line on the ETCH layer (default: shop standard).' },
        align: { type: 'boolean', description: 'flat_dxf: turn the blank so its longest straight edge runs along X (default true).' },
        view: { type: 'string', enum: ['current', 'iso', 'front', 'back', 'right', 'left', 'top', 'bottom'], description: 'build_pdf / build_html: the view the pictures are taken from / the page opens in (default current: the way the model is turned now).' },
        overwrite: { type: 'boolean' },
      },
      required: ['format', 'path'],
    },
  },
  {
    name: 'create_drawing',
    description: 'Make a shop drawing (ANSI B, 17 x 11, third-angle) of the design and open it: a base view plus optional top / side / iso projected views and a parts list, laid out and scaled to fit; with dimensions: true, a made part\'s dimensions too. A drawing of one part shows it as made (as modelled, before machine axes or component moves turned it); several parts are drawn where they stand. Views are named by where they look from: FRONT, TOP, SIDE (from the right), BACK, LEFT SIDE, BOTTOM, ISO.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The sheet\'s name when it goes into the design\'s drawing (default the part\'s name for one body, else Sheet n), or the new drawing\'s.' },
        bodies: { type: 'array', items: { type: 'string' }, description: 'Only these bodies (default all visible).' },
        new_drawing: { type: 'boolean', description: 'A drawing of its own. Default: one drawing per design - when the design has a drawing, this goes in it as a new sheet with its own title block, heading and parts list.' },
        base_view: { type: 'string', enum: ['front', 'back', 'top', 'bottom', 'left', 'right', 'iso-tr', 'iso-tl', 'iso-br', 'iso-bl'] },
        top: { type: 'boolean' }, side: { type: 'boolean' }, iso: { type: 'boolean' },
        hidden_lines: { type: 'boolean' },
        parts_list: { type: 'boolean' },
        project: { type: 'string' }, title: { type: 'string' },
        dimensions: { type: 'boolean', description: 'A made part\'s shop drawing: room between the views and its dimensions (overall sizes, hole sizes and positions), as drawing_dimensions "auto".' },
        spacing: { type: 'number', description: 'Paper inches between the views (default 1.1; 1.75 with dimensions, which need at least 1.5: less is raised to it and the answer says so).' },
        linear_precision: { type: 'string', description: 'The drawing\'s Linear Dimension Precision: 1/2 .. 1/128 (default Preferences > Drawing, 1/16).' },
        angular_precision: { type: 'string', description: 'The drawing\'s Angular Dimension Precision: decimal places of a degree, "0" .. "0.12345678" (default Preferences > Drawing, 0).' },
      },
    },
  },
  // --- 0.113.0 c115d --- the shop drawing symbols, tolerances, hole notes and tables, and the new views
  {
    name: 'drawing_symbols',
    description: 'Shop drawing symbols, tolerances and views on a part drawing\'s sheet (as the DRAWING commands make them; each write one undo step, a refused call changes nothing). '
      + 'Points are model points [x, y, z] in inches, found in the view given (view: its label, id or 1-based place; default the only model view); at_paper is [x, y] paper inches from the sheet\'s top-left, y down (default: beside what it points at). dims are indexes from drawing_dimensions "list". '
      + 'ACTIONS. "list" (default): the sheet\'s symbols (id, kind, view, fields, text) and hole tables (rows). "holes": the holes a view shows (Hole features, Threads and round Extrude cuts: center, seen end on or from the side, dia, through, depth, kind, thread). '
      + '"tolerance": dims, tolerance {kind: none | symmetric (upper: the ± value) | deviation (upper, lower: signed inches, .005 / -.002) | limits (upper, lower added to the size) | basic | reference | fit (fit "H7/g6", "H7", "g6" or an inch class RC1-RC9, LC1-LC11, LT1-LT6, LN1-LN3, FN1-FN5; member hole | shaft; show class | dev | limits), places 1-5 (default 3)} or "document" (back on the drawing\'s default). "default_tolerance": the drawing\'s default for dimensions without their own (tolerance, kind none clears it). '
      + '"gdt_frame": fields {characteristic (straightness, flatness, circularity, cylindricity, lineprofile, surfaceprofile, angularity, perpendicularity, parallelism, position, concentricity, symmetry, circularrunout, totalrunout), tolerance (".010"), diameter, modifiers [M, L, F, P, T, S, U, ST], projected (the P zone\'s height), datums [{letter, modifier M | L | S}] up to three, composite {tolerance, diameter, datums}}; on a leader to point (+ view), under a dimension (dim) or free (at_paper). '
      + '"datum": fields {letter}; on the edge at point (+ view) or a dimension (dim). "surface": fields {type basic | removal | noremoval, ra, raMin, method, lay ("", "=", "perp", "X", "M", "C", "R", "P"), allowance, all_around, leader}; point + view or at_paper. "edge": fields {type "+" | "-" | "±", size, size2}. '
      + '"weld": point (the joint the arrow points at) + view, fields {arrow and other: {type fillet | square | v | bevel | u | j | flarev | flarebevel | plug | spot | seam | back | surfacing, size, throat, length, pitch, angle, root, count, contour flush | convex | concave, finish C | G | H | M | R | U, centered}, all_around, field, tail, tail_box, stagger, dir right | left}. '
      + '"hole_note": hole (the hole\'s center, from "holes") + view, fields {places 1-4, count one | all (nX of the same size), one_line}: its words come from the hole (size, THRU or depth, counterbore / countersink, thread) and follow it. "chamfer_note": edge [[x,y,z],[x,y,z]] (the chamfer\'s line seen edge on; a line that is no chamfer is refused) + view, fields {form dxa | dxd, fmt frac | dec, places}. '
      + '"hole_table": view, origin (model point at X0 Y0), at_paper (its top-left), title, group (by size, default true), places. "edit": id + fields by the names its add takes (tolerance or tol ...; replaces what it says; an unknown field is refused, and an edit that changes nothing makes no undo step: unchanged). "delete": ids (symbols or hole tables). '
      + '"aux_view": view (the parent), edge [[x,y,z],[x,y,z]] to look square at, side (left | right | above | below on the paper: across the edge as the paper shows it, so an edge running left to right takes above or below) or at_paper (where on its line it goes), label, scale (its own, as "1:4"; default the parent\'s); it is placed on the drawing area clear of the title block and the other views (moved out along its line as far as it must), or refused when there is no room, naming the views in its way (drawing_layout edit_view moves or scales them). "break_view": view, breaks [{direction horizontal | vertical, from, to}] (the stretch taken out), gap (paper inches, default 0.25), style jagged | straight | curved; dimensions across a break keep the true size. "crop_view": view, shape rect | circle | outline, points (rect: two corners; circle: center and a point on it; outline: 3+), show_boundary, or remove: true. "exploded_view": the design\'s Explode fully apart: orientation (iso-tr default, front, top ...), scale, at_paper, trails, hidden, label.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'holes', 'tolerance', 'default_tolerance', 'gdt_frame', 'datum', 'surface', 'edge', 'weld', 'hole_note', 'chamfer_note', 'hole_table', 'edit', 'delete', 'aux_view', 'break_view', 'crop_view', 'exploded_view'] },
        drawing: { type: 'string' }, sheet: { type: 'integer' },
        view: { anyOf: [{ type: 'string' }, { type: 'integer' }] },
        point: { type: 'array', items: { type: 'number' } },
        hole: { type: 'array', items: { type: 'number' } },
        origin: { type: 'array', items: { type: 'number' } },
        edge: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
        points: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
        at_paper: { type: 'array', items: { type: 'number' } },
        dim: { type: 'integer' }, dims: { type: 'array', items: { type: 'integer' } },
        tolerance: { anyOf: [{ type: 'string', enum: ['document'] }, { type: 'object', properties: { kind: { type: 'string', enum: ['none', 'symmetric', 'deviation', 'limits', 'basic', 'reference', 'fit'] }, upper: { type: 'number' }, lower: { type: 'number' }, places: { type: 'integer' }, fit: { type: 'string' }, member: { type: 'string', enum: ['hole', 'shaft'] }, show: { type: 'string', enum: ['class', 'dev', 'limits'] } } }] },
        fields: { type: 'object' },
        id: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } },
        title: { type: 'string' }, group: { type: 'boolean' }, places: { type: 'integer' },
        side: { type: 'string', enum: ['left', 'right', 'above', 'below'] }, label: { type: 'string' },
        breaks: { type: 'array', items: { type: 'object', properties: { direction: { type: 'string', enum: ['horizontal', 'vertical'] }, from: { type: 'array', items: { type: 'number' } }, to: { type: 'array', items: { type: 'number' } } } } },
        gap: { type: 'number' }, style: { type: 'string', enum: ['jagged', 'straight', 'curved'] },
        shape: { type: 'string', enum: ['rect', 'circle', 'outline'] }, show_boundary: { type: 'boolean' }, remove: { type: 'boolean' },
        orientation: { type: 'string' }, scale: { anyOf: [{ type: 'number' }, { type: 'string' }], description: 'aux_view, exploded_view: "1:4", "2:1" or paper inches per model inch.' }, trails: { type: 'boolean' }, hidden: { type: 'boolean' },
      },
    },
  },
  // (0.118.0 c118v) a part drawing's sheet laid out: its views, balloons, title block and notes (automation/drawlayout.js)
  {
    name: 'drawing_layout',
    description: 'Lay out a part drawing\'s sheet (one create_drawing made, or any sheet of model views): list it, add, move, scale, label and delete views, set which bodies a view leaves out, balloons, the title block (with the logo) and free notes - stored as the DRAWING commands store them, so the person can go on in the GUI. Each write is one undo step (the undo tool takes it back); a refused call changes nothing and says the fix. UNITS: at_paper is [x, y] paper inches from the sheet\'s top-left corner, y DOWN; model points [x, y, z] are inches; a scale is "1:4", "2:1", "1/4", 3/4" = 1\'-0" or a number (paper inches per model inch: 0.25 = 1:4). VIEWS are named by their label, id or 1-based place (list gives them); drawing and sheet pick where (default the open sheet; sheet: its number or name). '
      + 'ACTIONS. "list" (default): every view (id, label, kind base | projected | section | detail | aux | flat | blank | plan | ductsection, parent, orientation / direction, at_paper, box_paper, scale and scale_number, scale_own, label_text, show_label, show_scale, label_at_paper, label_offset, bodies, hidden_bodies, hidden_list, children, section / detail letter), drawing_area_paper, the title block\'s fields, balloons (item numbers), notes, the parts list rows and tables; overlapping_views when views run into each other. '
      + '"add_view": kind "base" (orientation front | back | top | bottom | left | right | iso-tr | iso-tl | iso-br | iso-bl, bodies [names] or component, style hidden | visible, tangent_edges), "projected" (parent, direction right | left | top | bottom | iso-tr | iso-tl | iso-br | iso-bl: the side of the parent it goes on, third angle), "section" (parent: a base or projected view; the cut line through two model points, through [[x, y, z], [x, y, z]], or a cutting plane {point, normal} seen edge on in the parent; look: the way its arrows point, left | right | up | down on the paper or a model direction [x, y, z] - it goes on its projection line on the side the drafting standard puts it: third angle (the default) on the side it is looked from, its arrows pointing away from it (look "down" on a level cut line puts it ABOVE the line, "up" below), first angle on the side its arrows point to; scale: its own (default its parent\'s); in_line false or an at_paper off the line stands it anywhere, off its projection line (a removed section; the answer says so); letter) or "detail" (parent, center: a model point, radius in model inches, letter); label, show_label, show_scale; at_paper and scale, or left out: a base view takes the sheet\'s base view scale (else one that fits) and a free spot, scaled down when the sheet has no room; projected and section views take their parent\'s scale and slide out from it to the first clear spot (1/4 in clear of the other views, tables, notes and the title block), kept in line with it; a detail is drawn 2 to 8 times its parent\'s scale. Refused when there is no room, naming the room it needed, the views in the way and a spot that has room. '
      + '"edit_view": view and at_paper (a projected or auxiliary view lined up with its parent moves only along its line; a section given a place off its line stands there, off its projection line, and the answer says so; its child views move with it), in_line (a section: false stands it off its projection line, true slides it back onto the line), scale (a base, detail, flat, section or auxiliary view; projected views follow their parent; "parent" puts a section or auxiliary view back on its parent\'s), style (hidden: visible and hidden lines, visible: visible lines only, parent: a projected view drawn as its parent - Edit View\'s Style), tangent_edges (Edit View\'s Tangent edges), label, show_label, show_scale (the "SCALE 1:2" line under the label: its own switch; on by default under a section or detail, off under other views), label_at ([dx, dy] paper inches from the view\'s place to its label, null for the automatic place), letter (a section or detail), hide_bodies / show_bodies (body names: the bodies this view leaves out, stored on the view as hideBodies; show_bodies "all" shows every one again; a projected, section or auxiliary view with no list of its own follows its parent\'s, a detail view always does, and a change carries on to the child views that agreed with this one; list gives hidden_bodies as drawn and hidden_list: its own, from its parent or none). "delete_view": view or views; with_dependents: true also deletes the views made from it (refused without it); its dimensions, balloons and notes go with it. '
      + '"balloon": op "add" (view, item: a parts list item number, body, or point: a model point on the part, where its leader ends; at_paper, else out from the view beside it; text overrides the number), "edit" (id, at_paper, text "" back to the item number, body / item / point), "delete" (ids), "auto" (view: a balloon for every parts list row it shows that has none, as Auto Balloon). '
      + '"title_block": fields {project, title, heading, drawn, date, code (job_number), dwg_no, weight, scale ("auto" = the base view\'s), company, logo (an absolute path to a .png, .jpg or .svg on this PC, or a data URL; "" takes it off), custom {field: value}}; approved, checked, rev, revisions, notes and the trades\' signatures are the person\'s and refused, as drawing_sheet set_title refuses them: a part\'s sheet its own fields, written where the Title Block window writes them; company and logo are kept in the preferences for every drawing, as that window keeps them; a heading that was the project and title written out follows them. '
      + '"note": op "add" (text with \\n between lines, at_paper: where its first line starts, height 0.1 | 0.125 (default) | 0.18 | 0.25 | 0.5 paper inches, bold, color black | red, align left | center), "edit" (id and what changes), "delete" (ids).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add_view', 'edit_view', 'delete_view', 'balloon', 'title_block', 'note'], description: 'What to do (default list).' },
        drawing: { type: 'string', description: 'A drawing\'s name or id, or a sheet\'s name (default the open drawing).' },
        sheet: { anyOf: [{ type: 'integer' }, { type: 'string' }], description: 'The sheet: its 1-based number or its name (default the open sheet).' },
        view: { anyOf: [{ type: 'string' }, { type: 'integer' }], description: 'edit_view, delete_view, balloon: the view (label, id or 1-based place).' },
        views: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'integer' }] }, description: 'delete_view: several views.' },
        kind: { type: 'string', enum: ['base', 'projected', 'section', 'detail'], description: 'add_view: the kind of view.' },
        parent: { anyOf: [{ type: 'string' }, { type: 'integer' }], description: 'add_view projected, section, detail: the view it is made from.' },
        orientation: { type: 'string', enum: ['front', 'back', 'top', 'bottom', 'left', 'right', 'iso-tr', 'iso-tl', 'iso-br', 'iso-bl'], description: 'add_view base: where it looks from (default front).' },
        direction: { type: 'string', enum: ['right', 'left', 'top', 'bottom', 'iso-tr', 'iso-tl', 'iso-br', 'iso-bl'], description: 'add_view projected: the side of its parent it goes on.' },
        bodies: { type: 'array', items: { type: 'string' }, description: 'add_view base: only these bodies (names from get_state; default the sheet\'s).' },
        component: { type: 'string', description: 'add_view base: only this component\'s bodies ("Bracket" or "Bracket:1").' },
        style: { type: 'string', enum: ['hidden', 'visible', 'parent'], description: 'add_view base, edit_view: visible and hidden lines (a new base view\'s default, as Base View\'s; an iso: visible) or visible lines only; edit_view of a projected view: parent (drawn as its parent).' },
        tangent_edges: { type: 'boolean', description: 'add_view base, edit_view: the lines where a curve runs into a flat (default true).' },
        in_line: { type: 'boolean', description: 'add_view section, edit_view of a section: true on its projection line from the parent (default), false anywhere on the sheet (a removed section).' },
        through: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: 'add_view section: the cut line\'s two ends, model points [[x, y, z], [x, y, z]] inches.' },
        plane: { type: 'object', properties: { point: { type: 'array', items: { type: 'number' } }, normal: { type: 'array', items: { type: 'number' } } }, description: 'add_view section: the cutting plane, a model point on it and its normal (seen edge on in the parent).' },
        look: { anyOf: [{ type: 'string', enum: ['left', 'right', 'up', 'down'] }, { type: 'array', items: { type: 'number' } }], description: 'add_view section: the way it looks (its arrows): on the paper, or a model direction [x, y, z].' },
        center: { type: 'array', items: { type: 'number' }, description: 'add_view detail: the circle\'s middle, a model point [x, y, z] inches.' },
        radius: { type: 'number', description: 'add_view detail: the circle\'s radius in model inches.' },
        letter: { type: 'string', description: 'add_view section / detail, edit_view: its letter (default the next free one; not I, O, Q, S, X, Z).' },
        at_paper: { type: 'array', items: { type: 'number' }, description: 'add_view, edit_view: the view\'s place (its middle); balloon: the balloon\'s middle; note: where its first line starts. [x, y] paper inches from the top-left, y down.' },
        scale: { anyOf: [{ type: 'string' }, { type: 'number' }], description: 'add_view, edit_view: "1:4", "2:1", "1/4", 3/4" = 1\'-0" or paper inches per model inch (a section\'s own, else its parent\'s); edit_view of a section or auxiliary view: "parent" follows its parent again.' },
        label: { type: 'string', description: 'add_view, edit_view: the words under the view.' },
        show_label: { type: 'boolean', description: 'add_view, edit_view: the label on or off.' },
        show_scale: { type: 'boolean', description: 'add_view, edit_view: the SCALE line under the label on or off (its own switch).' },
        label_at: { anyOf: [{ type: 'array', items: { type: 'number' } }, { type: 'null' }, { type: 'string', enum: ['auto'] }], description: 'edit_view: [dx, dy] paper inches from the view\'s place to its label (y down); null or "auto": AlmostCAD places it.' },
        hide_bodies: { type: 'array', items: { type: 'string' }, description: 'edit_view: bodies this view leaves out (names or ids).' },
        show_bodies: { anyOf: [{ type: 'array', items: { type: 'string' } }, { type: 'string', enum: ['all'] }], description: 'edit_view: bodies this view shows again, or "all".' },
        with_dependents: { type: 'boolean', description: 'delete_view: also delete the views made from it.' },
        op: { type: 'string', enum: ['add', 'edit', 'delete', 'auto'], description: 'balloon: add (default), edit, delete or auto; note: add (default), edit or delete.' },
        id: { type: 'string', description: 'balloon / note edit: its id from list.' },
        ids: { type: 'array', items: { type: 'string' }, description: 'balloon / note delete: ids from list.' },
        item: { anyOf: [{ type: 'integer' }, { type: 'string' }], description: 'balloon: the parts list item number it shows.' },
        body: { type: 'string', description: 'balloon: the body it points at.' },
        point: { type: 'array', items: { type: 'number' }, description: 'balloon: a model point [x, y, z] on the part, where its leader ends.' },
        text: { type: 'string', description: 'balloon: words instead of the item number ("" back to it); note: the note\'s words (\\n between lines).' },
        fields: { type: 'object', description: 'title_block: the fields to set (see the description).' },
        height: { type: 'number', enum: [0.1, 0.125, 0.18, 0.25, 0.5], description: 'note: the letters\' height in paper inches.' },
        bold: { type: 'boolean', description: 'note: bold letters (a heading).' },
        color: { type: 'string', enum: ['black', 'red'], description: 'note: black (default) or red.' },
        align: { type: 'string', enum: ['left', 'center'], description: 'note: left (default) or centered on at_paper.' },
      },
    },
  },
  {
    name: 'export_drawing',
    description: 'Export the open (or named) drawing: pdf (every sheet, 17 x 11) or dxf (one sheet, paper inches). "path" is an absolute file path on this PC.',
    inputSchema: { type: 'object', properties: { format: { type: 'string', enum: ['pdf', 'dxf'] }, path: { type: 'string' }, drawing: { type: 'string', description: 'A drawing\'s name, or a sheet\'s (PDF: the whole drawing; DXF: that sheet).' }, sheet: { type: 'integer', description: 'dxf: sheet number (default the open sheet).' }, overwrite: { type: 'boolean' } }, required: ['format', 'path'] },
  },  // --- 0.113.0 c115r --- scene lights, final renders, storyboards, videos (a decal is add_feature "decal")
  {
    name: 'scene_light',
    description: 'RENDER > SETUP > Scene Light: lights placed in the scene, kept with the design (every change one undo step), shining in the realistic look and in renders (in_canvas_render, render_to_file). '
      + 'action "list" (default), "add" (kind point | spot | area | directional, at [x, y, z] where it is, aim [x, y, z] where it shines - spot, area, directional; default straight down), "edit" (light: its name or id, and what changes), "delete" (light). '
      + 'color "#rrggbb" or kelvin (1000-12000: a colour temperature, 2700 warm bulb, 4000 shop LED, 6500 daylight); intensity in lumens (lux for directional; the scene\'s environment is 1000 lx at its default); cone_angle_deg and falloff (0-1) for a spot; width and height for an area light; on true / false; name. Lengths in inches or with units.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'edit', 'delete'] },
        light: { type: 'string', description: 'edit / delete: the light\'s name or id (list shows them).' },
        kind: { type: 'string', enum: ['point', 'spot', 'area', 'directional'] },
        name: { type: 'string' },
        at: { type: 'array', items: { type: ['number', 'string'] }, description: '[x, y, z] where the light is.' },
        aim: { type: 'array', items: { type: ['number', 'string'] }, description: '[x, y, z] where it shines (spot, area, directional).' },
        color: { type: 'string' },
        kelvin: { type: 'number' },
        intensity: { type: 'number' },
        cone_angle_deg: { type: 'number' },
        falloff: { type: 'number' },
        width: { type: ['number', 'string'] },
        height: { type: ['number', 'string'] },
        on: { type: 'boolean' },
      },
    },
  },
  {
    name: 'render_to_file',
    description: 'RENDER > RENDER > Render: the scene (as RENDER shows it: scene_settings, lights, decals, depth of field) path traced on the graphics card at a set size, queued behind other renders while AlmostCAD keeps working; the picture goes into the design\'s Render Gallery. '
      + 'action "start" (size 720p | 1080p | 1440p | 4k, or width + height up to 3840; quality draft 64 | good 256 | final 1024 | excellent 4096 samples, or samples; or minutes: a time limit; format png | jpg; denoise (default true); name; wait: true waits until it is done, up to wait_seconds, default 120), "status" (the queue and the gallery; wait: true waits for the queue), "cancel" (render), "list", "save" (render, path: a .png or .jpg as the render was made, overwrite), "delete" (render: out of the gallery), "clear" (finished ones off the queue). Needs a graphics card with WebGPU: start says so when there is none. Only save a file when the user asks for one.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['start', 'status', 'cancel', 'list', 'save', 'delete', 'clear'] },
        size: { type: 'string', enum: ['720p', '1080p', '1440p', '4k', 'custom'] },
        width: { type: 'integer' },
        height: { type: 'integer' },
        quality: { type: 'string', enum: ['draft', 'good', 'final', 'excellent'] },
        samples: { type: 'integer' },
        minutes: { type: 'number' },
        format: { type: 'string', enum: ['png', 'jpg'] },
        denoise: { type: 'boolean' },
        name: { type: 'string' },
        render: { type: 'string', description: 'cancel / save / delete: a render\'s name or id.' },
        path: { type: 'string' },
        overwrite: { type: 'boolean' },
        wait: { type: 'boolean' },
        wait_seconds: { type: 'integer' },
      },
    },
  },
  {
    name: 'storyboard',
    description: 'The ANIMATION workspace: storyboards of the design on a time bar (kept with the design, every change one undo step). action "state" (default: the storyboards and the current one\'s actions with ids, starts and durations), "open" / "close" (show ANIMATION / back to DESIGN), "new" (name), "switch" / "rename" / "delete" (storyboard: name or id), '
      + '"add_action" (kind: view - the camera moves to view: current or iso, front, back, right, left, top, bottom; transform - targets move [dx, dy, dz] and / or turn angle_deg about axis X | Y | Z through their middle; explode_one / explode_all - auto explode one level or all levels; collapse - put back what was exploded; show / hide - targets; opacity - targets fade to opacity 0-1; start (seconds, default the playhead) and duration (seconds, default 1)), '
      + '"edit_action" (action_id and what changes), "delete_action" (action_id), "set_time" (time: the canvas shows the storyboard then), "play" (shows its end). targets: component or body names. publish_video saves it as a video.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['state', 'open', 'close', 'new', 'switch', 'rename', 'delete', 'add_action', 'edit_action', 'delete_action', 'set_time', 'play'] },
        storyboard: { type: 'string' },
        name: { type: 'string' },
        kind: { type: 'string', enum: ['view', 'transform', 'explode_one', 'explode_all', 'collapse', 'show', 'hide', 'opacity'] },
        action_id: { type: 'string' },
        targets: { type: 'array', items: { type: 'string' } },
        move: { type: 'array', items: { type: ['number', 'string'] } },
        axis: { type: 'string', enum: ['X', 'Y', 'Z'] },
        angle_deg: { type: 'number' },
        opacity: { type: 'number' },
        view: { type: 'string', description: 'add_action view: current, iso, front, back, right, left, top or bottom.' },
        start: { type: 'number' },
        duration: { type: 'number' },
        time: { type: 'number' },
      },
    },
  },
  {
    name: 'publish_video',
    description: 'Publish Video: a storyboard (source storyboard, storyboard: name; default the current one), a motion study (source study, study: name) or a turntable (source turntable: one turn about the view, seconds) drawn frame by frame and saved as an MP4 (H.264; size 720p | 1080p | 4k, fps 24 | 25 | 30 | 60) or an animated GIF that loops (format gif, at most 1280 wide). background screen (as on screen, default) or white. path: an absolute .mp4 or .gif path (overwrite to replace a file). The design is put back as it was after. Only when the user asks for a video.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', enum: ['storyboard', 'study', 'turntable'] },
        storyboard: { type: 'string' },
        study: { type: 'string' },
        seconds: { type: 'number' },
        size: { type: 'string', enum: ['720p', '1080p', '4k'] },
        fps: { type: 'integer', enum: [24, 25, 30, 60] },
        format: { type: 'string', enum: ['mp4', 'gif'] },
        background: { type: 'string', enum: ['screen', 'white'] },
        path: { type: 'string' },
        overwrite: { type: 'boolean' },
      },
      required: ['path'],
    },
  },
  // --- 0.113.0 c115a --- the person's own scripts and add-ins (UTILITIES > ADD-INS > Scripts and Add-Ins)
  {
    name: 'scripts',
    description: 'The person\'s own scripts and add-ins (JavaScript in their Scripts and AddIns folder, run in a sandbox that reaches only AlmostCAD\'s scripting API). "list": the scripts and add-ins there (name, version, description, author; an add-in\'s commands, whether it is running and starts with AlmostCAD; one that cannot run says why). "run": run a script by its name, as the Run button does: its changes are one undo step, the answer carries what it printed (output) and what its run() returned (result), an error names its file and line. Running a script is the PERSON\'S decision, like saving: only when they asked for that script to run, with confirmed_by_person: true. Add-ins are started and stopped by the person in the Scripts and Add-Ins window. A script run here cannot wait for the person: its calls that would open a window (almost.ui.confirm, almost.ui.dialog, almost.files.open / save, a folder or design to pick, the network question) are refused at once with an error the script sees (the run fails unless it catches it); such a script is the person\'s to run from the Scripts and Add-Ins window.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'run'] },
        name: { type: 'string', description: 'run: the script\'s name, as list gives it.' },
        confirmed_by_person: { type: 'boolean', description: 'run: true only when the person asked for this script to run now.' },
      },
      required: ['action'],
    },
  },
  // --- 0.116.0 c116n --- the CUT workspace
  {
    name: 'cut',
    description: 'The CUT workspace: the design\'s flat parts nested on sheets and written as cutting programs for the shop\'s tables (the plasma 5\' x 10\'; the laser 5\' x 20\' is not set up: it nests but writes no program). Kept with the design (every change one undo step); the stock library and the machines are the shop\'s settings. Inches. '
      + 'action "state" (default): the parts (source, quantity, material, thickness, gauge, rotation rule, priority, size), the nests (one per material and thickness: machine, utilization, out_of_date, each sheet\'s stock and parts with index, x, y, rotation, the parts left over) and the nest settings. "open" / "close": show CUT / back to DESIGN; "show": view "nest" (the sheets from above) or "design". '
      + '"add_parts": parts [{ from: a sheet metal body ("Body1"; its flat pattern), a plate (its body: it lies on its biggest flat face; or a face: {"body": "Plate", "face": {"normal": [0, 0, 1]}}) or a sketch profile ({"sketch": "Sketch1", "region": 0}), or dxf: a .dxf path (each closed outline of its cut layers a part); name, quantity, material (Galvanized steel, Stainless steel, Aluminum, Carbon steel plate), thickness ("24 ga", inches, or "auto" = the design\'s; a sketch profile or a DXF needs one), rotation (free, 0-180, none), priority (1 nested first .. 9, 5 normal) }]. The part keeps its link: a design change updates it (outline; a thickness given as "auto" follows the design, thickness_from "design" in state, and a flat pattern cut from its own rule\'s material follows the rule\'s material too, so the part can move to another nest) and marks its nest out of date. '
      + '"edit_part" (part, then any of name, quantity, material + thickness ("auto" = the design\'s again), rotation, priority); "remove_parts" (parts). '
      + '"nest": every material and thickness (or one: nest), true shape, the best of several tries within the time limit; part_gap (0.25; 1/16 to 4 in), edge_margin (0.125), rotation_step (90, 45, 30, 15), parts_in_holes, remnants_first (default true; false: new stock only, remnants only when there is no new stock of that material and thickness), sheets ("all" or size ids 48x96, 48x120, 60x120, coil60), time_limit_s, tries (1 to 100), machine (plasma, laser); kept as the design\'s settings. Common-line cutting is off. '
      + '"move_part" (nest, sheet 1.., index, x, y: where the part\'s lower left corner goes on the sheet; refused when it breaks the part gap or the edge margin), "rotate_part" (nest, sheet, index; back: true turns the other way; by the rotation step, as its rule allows), "swap_parts" (nest, sheet, index, other_sheet, other_index). '
      + '"program" (nest, sheet): the sheet\'s program text (G90 G70, one feed for the material and thickness, arcs as G02 / G03 with I J, holes before outlines, inside-out, separation cut on coil, park, M30; refused for a nest that is out of date; a part whose source is gone from the design is left out, said in left_out, and a sheet with nothing left to cut is refused). "nest" again takes each part where it is now: a nest left with no parts is taken away. "write_programs" / "export_dxf" (folder; nests): a .cnc / a nest .dxf per sheet. "report" / "labels" (path .pdf; nests): the sheet report (a page per sheet: picture, parts and counts, utilization, material, program name) / the part labels (30 a letter sheet). '
      + '"stock": the sheet sizes, the library (per material and thickness, on hand) and the remnants kept; "set_stock": library [{ size, material, thickness, on_hand }] (clear_remnants). "keep_remnants" (nests, shape: "rect" | "shape", min_size, take_off): each sheet\'s offcut into the library, the sheets used off the stock on hand. "machines"; "set_machine" (machine, leads, lead_in, lead_out, or feed with material and thickness). '
      + '"toolpath" (nest, sheet): play the sheet\'s program in SHOP\'s Toolpath Check. "bend" (part): the press brake\'s bend sequence of a sheet metal part in SHOP.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['state', 'open', 'close', 'show', 'add_parts', 'edit_part', 'remove_parts', 'nest', 'move_part', 'rotate_part', 'swap_parts', 'program', 'write_programs', 'export_dxf', 'report', 'labels', 'stock', 'set_stock', 'keep_remnants', 'machines', 'set_machine', 'toolpath', 'bend'] },
        view: { type: 'string', enum: ['nest', 'design'] },
        parts: { description: 'add_parts: a list of parts (see the description); remove_parts: part names.' },
        part: { type: 'string', description: 'A part by its name (state lists them).' },
        name: { type: 'string' },
        quantity: { type: 'integer' },
        material: { type: 'string' },
        thickness: { description: 'A gauge ("24 ga"), inches (0.0598, "3/16 in") or "auto".', anyOf: [{ type: 'number' }, { type: 'string' }] },
        rotation: { type: 'string', enum: ['free', '0-180', 'none'] },
        priority: { type: 'integer' },
        nest: { type: 'string', description: 'A nest by its material and thickness ("Galvanized steel 24 ga"; state lists them).' },
        nests: { description: 'A nest or a list of them (default every nest).' },
        part_gap: { type: 'number' },
        edge_margin: { type: 'number' },
        rotation_step: { type: 'integer', enum: [90, 45, 30, 15] },
        parts_in_holes: { type: 'boolean' },
        remnants_first: { type: 'boolean' },
        sheets: { description: '"all" or a list of size ids: 48x96, 48x120, 60x120, coil60.' },
        time_limit_s: { type: 'number' },
        tries: { type: 'integer' },
        machine: { type: 'string', enum: ['plasma', 'laser'] },
        sheet: { type: 'integer', description: 'A sheet of the nest, 1 the first.' },
        index: { type: 'integer', description: 'A part on the sheet by its index (state lists them).' },
        other_sheet: { type: 'integer' },
        other_index: { type: 'integer' },
        x: { type: 'number' },
        y: { type: 'number' },
        back: { type: 'boolean' },
        folder: { type: 'string', description: 'write_programs / export_dxf: an absolute folder on this PC.' },
        path: { type: 'string', description: 'report / labels: an absolute .pdf path on this PC.' },
        overwrite: { type: 'boolean', description: 'Replace existing files (default false: refused).' },
        library: { type: 'array', items: { type: 'object' } },
        clear_remnants: { type: 'boolean' },
        shape: { type: 'string', enum: ['rect', 'shape'] },
        min_size: { type: 'number' },
        take_off: { type: 'boolean' },
        leads: { type: 'boolean' },
        lead_in: { type: 'number' },
        lead_out: { type: 'number' },
        feed: { type: 'number', description: 'set_machine: inches per minute for the material and thickness given.' },
      },
    },
  },
  // --- end 0.116.0 c116n ---
  // --- 0.113.0 c118f --- the analyses of surfaces and solids (src/surface/automation.js)
  {
    name: 'surface_analysis',
    description: 'INSPECT\'s analyses, kept in the design\'s Analysis folder and drawn over the bodies: zebra (stripes reflected on faces: a kink shows a crease), curvature (Curvature Map: faces colored blue flat to red tight), comb (Curvature Comb on edges and sketch curves), draft (faces green with the draft angle or more, yellow less, red undercut, against a pull direction), iso (the faces\' own u / v lines), min_radius (red where faces bend tighter than a radius, the tightest radius marked). '
      + 'action "list" (default); "add" (type, bodies — or edges / curves for comb — and options; one undo step, shown); "edit" (name, and what changes); "show" / "hide" (name: the browser\'s eye, no undo step); "delete" (name). options: zebra direction ("horizontal" / "vertical"), density, lock; curvature kind ("max", "gaussian", "mean"), radius (the radius drawn red, 0 = the tightest on the bodies); comb density, scale; draft angle (degrees), pull ("+Z" default, "-Z", "+X"...); iso u, v (counts), direction ("both", "u", "v"); min_radius radius (inches). curvature and min_radius answers give each body\'s tightest radius and where it is.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'edit', 'show', 'hide', 'delete'] },
        type: { type: 'string', enum: ['zebra', 'curvature', 'comb', 'draft', 'iso', 'min_radius'] },
        name: { type: 'string', description: 'The analysis (Zebra1, CurvatureMap1...) for edit / show / hide / delete.' },
        bodies: { description: 'Bodies to analyse: names or {"body": "Body1"}.' },
        edges: { description: 'comb: edges ({"body": "Surface1", "edge": 3}).' },
        curves: { description: 'comb: sketch curves ({"sketch": "Sketch1", "curve": "s1"}).' },
        options: { type: 'object', properties: { direction: { type: 'string' }, density: { type: 'number' }, lock: { type: 'boolean' }, kind: { type: 'string' }, radius: { type: 'number' }, scale: { type: 'number' }, angle: { type: 'number' }, pull: { type: 'string' }, u: { type: 'number' }, v: { type: 'number' } } },
      },
    },
  },
  // --- end 0.113.0 c118f ---
  // --- 0.113.0 c119t --- FORM: smooth bodies from a cage of faces (src/automation/form.js)
  {
    name: 'form',
    description: 'Freeform (FORM) bodies: a smooth surface over a cage of faces (vertices numbered from 0, faces as vertex lists, edges as vertex pairs), made a body as one timeline step "Form". '
      + 'action "create": primitive "box" (size l, w, h; faces l, w, h), "plane" (l, w; an open sheet: it needs "thicken" or closing to be a solid), "cylinder" (d, h; faces d, h), "sphere" (d; faces long, lat), "torus" (d1 round the ring, d2 the tube; faces d1, d2) or "quadball" (d; faces span); plane "XY" / "XZ" / "YZ", center [x, y, z] (one rule for every primitive: the middle of its base, on the plane; it rises from there along the plane\'s normal: a sphere d 4 at [0, 0, 0] on XY spans z 0 to 4; sizes are the smooth surface\'s, true to size; a size of 0 or less is refused); symmetry "none" / "mirror" (mirror: ["x", "y", "z"] the box\'s planes through its center) / "circular"; then "edits" in order; accuracy "standard" (one patch a face) / "fine" / "finest". '
      + 'action "edit": feature (Form1), edits (and a primitive to add). action "get": the cage (vertex_list with positions, face_list, creases) and the last conversion (patches, ms, max_deviation_in). '
      + 'edits: {"op": "move", "vertices": [..] (or "edges" [[a, b]], "faces"), "by": [dx, dy, dz], "soft": falloff radius}, {"op": "turn", vertices, "axis": "X"|"Y"|"Z", "angle" deg, "about": [x, y, z]}, {"op": "scale", vertices, "s"}, {"op": "crease" | "uncrease", "edges": [[a, b]], "vertices"}, {"op": "insert_edge", "edge": [a, b], "t"}, {"op": "subdivide", "faces", "mode": "simple" | "exact"}, {"op": "extrude", "faces" (or open "edges"), "by"}, {"op": "fill_hole", "edge" (open), "mode": "star" | "collapse"}, {"op": "bridge", "a": {"edges"}, "b": {"edges"}, "segments"}, {"op": "weld", "vertices", "mode": "midpoint" | "vertex" | "tolerance", "tol"}, {"op": "unweld", "edges"}, {"op": "bevel", "edges", "t", "segments"}, {"op": "slide", "edges", "s"}, {"op": "flatten", vertices}, {"op": "thicken", "t", "dir": "out" | "in" | "both", "type": "sharp" | "soft"}, {"op": "freeze" | "unfreeze", vertices}, {"op": "delete", "faces"}, {"op": "interpolate", "mode": "point" | "control"}, {"op": "make_uniform"}, {"op": "make_quads"}, {"op": "repair"}, {"op": "symmetry", "kind": "mirror" ("plane") | "circular" ("axis", "n", "origin") | "none", "duplicate": true to copy across and join}. '
      + 'With symmetry set, a move of one vertex moves its mirror / circular images. A form with open edges becomes a surface body (kind "surface": an area, no volume); Fill Hole, Bridge or Thicken it for a solid. One undo step a call; the answer has the body\'s box and volume and the conversion (time, max deviation from the smooth surface).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'edit', 'get'] },
        feature: { type: 'string', description: 'edit / get: the form (Form1).' },
        name: { type: 'string' },
        primitive: { type: 'string', enum: ['box', 'plane', 'cylinder', 'sphere', 'torus', 'quadball'] },
        size: { type: 'object', properties: { l: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, d: { type: 'number' }, d1: { type: 'number' }, d2: { type: 'number' } } },
        faces: { type: 'object', properties: { l: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, d: { type: 'number' }, long: { type: 'number' }, lat: { type: 'number' }, d1: { type: 'number' }, d2: { type: 'number' }, span: { type: 'number' } } },
        plane: { type: 'string', enum: ['XY', 'XZ', 'YZ'] },
        center: { type: 'array', items: { type: 'number' } },
        symmetry: { type: 'string', enum: ['none', 'mirror', 'circular'] },
        mirror: { type: 'array', items: { type: 'string', enum: ['x', 'y', 'z'] } },
        edits: { type: 'array', items: { type: 'object', additionalProperties: true } },
        accuracy: { type: 'string', enum: ['standard', 'fine', 'finest'] },
        keep_on_error: { type: 'boolean' },
      },
    },
  },
  // --- end 0.113.0 c119t ---
  // --- c120m --- the PRINT workspace
  {
    name: 'print',
    description: 'The PRINT workspace: the design\'s parts printed on an FFF printer (millimeters; the starting printers are a 300 x 300 x 300 mm Klipper printer (id 300-klipper) and a 36 x 36 in large format; your own in Preferences). Kept with the design (every change one undo step). '
      + 'action "state" (default): printer, material, settings, plates, parts (body, plate, x / y mm, turn_deg, size_mm), whether the slice is up to date. "open" / "close" / "show" (view plate or design). "printers" / "materials": the profiles; "set_printer" / "set_material" (profile: { id, name, bed [x, y], height, nozzle, maxSpeed, accel, retractLen, start, end (start and end not empty; {words} only nozzle_temp, bed_temp, first_nozzle_temp, first_bed_temp, layer_height, first_layer_height, material, nozzle, bed_x, bed_y, layers) } or { id, name, nozzle, bed, fan, speed, density, cost }) keep your own. '
      + '"settings" (printer, material, settings: { layer, firstLayer, walls, top, bottom, infill (percent), pattern grid / gyroid / lines, adhesion skirt / brim / none, skirtDistance, skirtLoops, brimWidth, spacing, edge }). "add_parts" (bodies: body references; arranged on the plate), "remove_parts" (parts), "move_part" (part, x, y, turn_z). '
      + '"orient": automatic (prefer support (least support, default) / height / balanced; answers the best and the next) or angles [x, y, z] degrees; parts (default the plate shown). "supports" (on, type tree / bar, angle (from upright, default 50), plate_only, density (5 to 100 percent)). "arrange" (spacing, edge mm, rotation_step 90 / 45 / 360 = none, all; the edge is raised to what the brim or skirt reaches, and the answer says so). '
      + '"check": closed meshes, on the bed, bigger than the bed (fix: split), overhangs with supports off, thin walls (once sliced). "slice" / "estimate": layers, time, filament, grams, cost and the G-code check. "split" (part, pins (0 to 12, default 2; a thin part has room for fewer and the answer says how many were made), pin_diameter, pin_depth, pin_clearance): Split for Bed. "export_gcode" / "export_3mf" (path, overwrite: true to write over an existing file): write the plate shown. "plates": each plate and its parts; with plate (1 = the first) it shows that plate. check, slice, estimate, export_gcode and export_3mf take plate too (that plate shown first), so plate 2 and on are sliced and written the same way.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['state', 'open', 'close', 'show', 'settings', 'printers', 'materials', 'set_printer', 'set_material', 'add_parts', 'remove_parts', 'move_part', 'orient', 'supports', 'arrange', 'check', 'slice', 'estimate', 'split', 'export_gcode', 'export_3mf', 'plates'] },
        view: { type: 'string', enum: ['plate', 'design'] },
        plate: { type: 'integer', minimum: 1, description: 'plates / check / slice / estimate / export_gcode / export_3mf: the plate to show first (1 = the first; state and plates say how many).' },
        printer: { type: 'string', description: 'A printer by id or name (printers lists them).' },
        material: { type: 'string', description: 'A material by id or name (materials lists them).' },
        settings: { type: 'object', description: 'Settings to change: layer, firstLayer, walls, top, bottom, infill, pattern, adhesion, skirtDistance, skirtLoops, brimWidth, spacing, edge.' },
        profile: { type: 'object', description: 'set_printer / set_material: the profile to keep as yours.' },
        bodies: { description: 'add_parts: a body reference or a list of them.' },
        parts: { description: 'Parts by body name or part id (state lists them).' },
        part: { type: 'string' },
        x: { type: 'number' }, y: { type: 'number' }, turn_z: { type: 'number' },
        prefer: { type: 'string', enum: ['support', 'height', 'balanced'] },
        angles: { type: 'array', items: { type: 'number' }, description: '[x, y, z] degrees.' },
        on: { type: 'boolean' }, type: { type: 'string', enum: ['tree', 'bar'] }, angle: { type: 'number' }, plate_only: { type: 'boolean' }, density: { type: 'number' },
        spacing: { type: 'number' }, edge: { type: 'number' }, rotation_step: { type: 'integer', enum: [90, 45, 360] }, all: { type: 'boolean' },
        pins: { type: 'integer' }, pin_diameter: { description: 'Value or expression ("1/4 in").' }, pin_depth: { description: 'Value or expression.' }, pin_clearance: { description: 'Value or expression.' },
        path: { type: 'string', description: 'export_gcode / export_3mf: an absolute file path on this PC.' },
        overwrite: { type: 'boolean', description: 'export_gcode / export_3mf: true to write over an existing file (default false: an existing file is refused).' },
      },
    },
  },
  // --- end c120m ---
  // --- c121c --- the MANUFACTURE workspace
  {
    name: 'cam',
    description: 'The MANUFACTURE workspace: CNC milling (3-axis) and turning (2-axis lathe) programs from the design. Kept with the design (every change one undo step); My Tools are the shop\'s settings. Inches, degrees. '
      + 'action "state" (default): the setups (kind mill / turn, machine, post, material, program number and name, wcs, stock and its size, model and fixture bodies) and their operations in order (type, tool, status ok / warn / error / stale / none / off, time_s, moves, warnings, params, feeds). "open" / "close": show MANUFACTURE / back to DESIGN. '
      + '"fields" (type): an operation type\'s fields (key, kind length / angle / count / bool / choice / text / faces / edges, options, default). "tools" (kind mill / turn): the sample library and My Tools (id, number T, type, size). "save_tool" (tool: { id, number, type flat | ball | bull | chamfer | drill | spot | tap | threadmill | face | turn | finish | groove | lthread | part | ldrill, desc, d, flutes, fluteLen, stickout, corner, tip, tipD, holder (collet, endmill, drillchuck, shellmill, tap, router), material carbide | hss, noseR, trail, width, thread, tpi }, feeds { aluminum: { sfm, chip | ipr } ... }) / "remove_tool" (tool): My Tools; the open design\'s operations that run a removed tool keep it and its feeds and speeds (kept_in_operations). '
      + '"create_setup" (kind mill | turn, name, machine (vmc-30, vmc-20, knee-cnc, router-24; lathe-10, lathe-8), post (fanuc, haas, linuxcnc, grbl; fanuc-lathe), material (aluminum, steel, stainless, plastic), wcs { z_axis +Z -Z +Y -Y +X -X (a lathe: its spindle axis), origin (mill: stock | model box point; lathe: model-front | stock-front | model-back), level top | middle | bottom, point front-left | front | front-right | left | center | right | back-left | back | back-right, flip_x, offset 54..59 }, stock { mode box | cylinder | body, side, top, bottom, radial, body; lathe: diameter, radial, front, back (the grip) }, model [bodies] (none: every body not a fixture), fixtures [bodies], placement { x, y, z_table } (where the WCS sits in the machine, for the travel check), program_number, program_name); "edit_setup" (setup, the same); "delete_setup". '
      + '"add_operation" (setup, type: mill face, adaptive2d, pocket2d, contour2d, slot, trace, thread, bore, chamfer, drill, adaptive3d, pocket3d, parallel, contour3d, scallop; lathe tface, trough, tfinish, tgroove, tthread, tdrill, tpart; tool (id, "T3" or its number; default the first that fits), params { field: value (numbers in inches or degrees, or expressions) } as "fields" lists them (e.g. region pockets | faces | outside, load, stepover, stepdown, multiDepth, leaveR, leaveA, direction climb | conventional, comp computer | control | wear, tabs, tabCount, tabWidth, tabHeight, leadR, ramp, finishPasses, holes all | diameter | faces, dMin, dMax, cycle drill | dwell | peck | chipbreak | tap | bore | boreStop, peck, designation, length, width, angle, slopeMin), faces / edges (picks: [{ "body": "Body1", "face": { "normal": [0, 0, 1], "near": [x, y, z] } }]), heights { clearance | retract | feed | top | bottom: { from stockTop | stockBottom | modelTop | modelBottom | selection | origin, offset } }, feeds { rpm, feed (in/min), sfm, ipr }, coolant flood | mist | air | off, name, generate (default true)): the toolpath is worked out at once (time_s, moves, warnings, errors: a move into the model). A number out of its field\'s range (stepover, stepdown, load, tolerance more than 0; counts whole) or feeds past the machine\'s top speed / feed is refused with the range, nothing added. "edit_operation" (operation, the same), "delete_operation", "suppress" (operation, on), "move_operation" (operation, by: -1 up / 1 down). '
      + '"generate" (setup, operations, force). "simulate" (setup, operations, leave, show): the program played on the stock - cycle_time_s, each operation\'s time, collisions (kind gouge: a cut into the model - the tool\'s envelope less 0.002", the control\'s compensation worked out, what a chamfer, thread or engraving cuts past the model allowed; holder, fixture or chuck, rapid into the stock, past the travel, shank), stock_left (the stock against the model plus leave, sampled at every cell or every 0.002" along a turned part: within_pct, away_from_walls_pct, max_over, max_gouge: the same measure as the gouge collisions). '
      + '"post" (setup, post, program_number, program_name, path .nc / .ngc / .tap, overwrite, save_with_errors, max_chars): the program in inches (G20, tool changes T M06 / G43 H, G54, arcs G02 / G03 I J, canned cycles G81-G86 where the post has them, LinuxCNC\'s taps as G33.1; a lathe: diameters, G96 / G50, G76; spindle speeds and feeds held to the machine\'s, in warnings) and its checks (no cut into the model, in the travel, cuts inside the stock and the tool, no rapid into the stock, arcs closed and none under G41 / G42 smaller than the tool, tool numbers match). GRBL has no cutter compensation: a contour with comp control or wear is refused on it (set comp computer). With a path, a program whose checks find an error is not written unless save_with_errors is true. "setup_sheet" (setup, path .pdf): the setup sheet.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['state', 'open', 'close', 'fields', 'tools', 'save_tool', 'remove_tool', 'create_setup', 'edit_setup', 'delete_setup', 'add_operation', 'edit_operation', 'delete_operation', 'suppress', 'move_operation', 'generate', 'simulate', 'post', 'setup_sheet'] },
        kind: { type: 'string', enum: ['mill', 'turn'] },
        setup: { type: 'string', description: 'A setup by its name (state lists them).' },
        operation: { type: 'string', description: 'An operation by its name.' },
        operations: { description: 'Operation names (default every one not suppressed).' },
        type: { type: 'string', description: 'An operation type (fields lists its fields).' },
        name: { type: 'string' },
        machine: { type: 'string' },
        post: { type: 'string', enum: ['fanuc', 'haas', 'linuxcnc', 'grbl', 'fanuc-lathe'] },
        material: { type: 'string', enum: ['aluminum', 'steel', 'stainless', 'plastic'] },
        wcs: { type: 'object' },
        stock: { type: 'object' },
        model: { description: 'Bodies to machine.' },
        fixtures: { description: 'Fixture bodies to miss.' },
        placement: { type: 'object' },
        program_number: { type: 'integer' },
        program_name: { type: 'string' },
        tool: { description: 'A tool id, "T3" or a number; save_tool: the tool record.' },
        params: { type: 'object' },
        faces: { description: 'Face picks.' },
        edges: { description: 'Edge picks.' },
        heights: { type: 'object' },
        feeds: { type: 'object' },
        coolant: { type: 'string', enum: ['flood', 'mist', 'air', 'off'] },
        generate: { type: 'boolean' },
        on: { type: 'boolean' },
        by: { type: 'integer' },
        force: { type: 'boolean' },
        leave: { type: 'number' },
        show: { type: 'boolean' },
        save_with_errors: { type: 'boolean', description: 'post with a path: write the program even when its checks find an error.' },
        path: { type: 'string', description: 'post: an absolute .nc path; setup_sheet: an absolute .pdf path on this PC.' },
        overwrite: { type: 'boolean' },
        max_chars: { type: 'integer' },
      },
    },
  },
  // --- end c121c ---
];

// --- 0.113.0 c114c --- configurations: one design, many sizes (document config_*), an inserted configured design and
// its configuration per instance (component insert_configured / configuration), every configuration exported (export
// format "configurations"), get_state's configuration, text parameters (set_parameter kind "text")
{
  const T = (n) => TOOLS.find((t) => t.name === n);
  const doc = T('document');
  doc.inputSchema.properties.action.enum.push('config_list', 'config_switch', 'config_add', 'config_delete', 'config_column', 'config_set', 'config_rules', 'config_check', 'config_paste', 'config_remove');
  doc.description += ' Configurations (UTILITIES > CONFIGURE): a table whose rows are configurations of this design ("24x12", "30x14 16ga") and whose columns are what changes - parameters, steps on or off, visibility, appearance, physical material, the sheet metal rule, joint values, inserted designs\' configurations - with a part number and description per row ({W} in either is parameter W\'s value). The design shows the active one; the timeline is shared. "config_list": the table (configurations with their cells by column heading, columns, rules, the active and Default, drawing_table). "config_add": a configuration named name (a copy of copy_of, else of the Default; part_number, description); the first call makes the table (one row, Default, holding the design as it is). "config_switch": make name the active one (component: an inserted design\'s instance) - its rules are checked first and a rule that fails stops it, naming the configuration and why. "config_delete": name (never the Default or the active one). "config_column": add columns of an aspect (parameter, suppress, visibility, appearance, material, sheet_rule, joint, component_config) for targets (parameter names, step names, body or component names, joints or their parameters, inserted designs\' components); every row takes the design\'s value now. "config_set": in configuration name set column to value (or cells {column: value}; columns "Name", "Part Number", "Description" too): expressions for parameters ("30 in"; text parameters take words), On / Off for suppress and visibility, a name for appearance, material, the sheet metal rule and a component\'s configuration; the active configuration\'s cells change the model at once. "config_rules": rules, one string each, replace the table\'s - a test each configuration must keep ("W in 24..36", "H <= W", "Finish == \'Galv\'", and / or) or one that sets values ("if W > 24 then T = 3/4 in"); answers the failures. "config_check": every configuration through the rules (the values they set are filled in). "config_paste": csv rows (a heading line: Name, Part Number, Description, then column headings) changed by name or added. "config_remove": the table goes, the design keeps the active configuration\'s values. A parameter changed with set_parameter (or a step suppressed, a body hidden...) while a configuration is active changes that configuration\'s cell only.';
  // description is the document tool's own key (c114v, a saved version's description): one description says both
  doc.inputSchema.properties.description.description = 'save (and close with save): the description kept with the version this save makes. config_add: the new configuration\'s description.';
  Object.assign(doc.inputSchema.properties, {
    copy_of: { type: 'string', description: 'config_add: the configuration the new one copies (default the Default).' },
    part_number: { type: 'string', description: 'config_add: the new configuration\'s part number ({W} = parameter W\'s value).' },
    aspect: { type: 'string', enum: ['parameter', 'suppress', 'visibility', 'appearance', 'material', 'sheet_rule', 'joint', 'component_config'], description: 'config_column: what the columns change.' },
    targets: { type: 'array', items: { type: 'string' }, description: 'config_column: what each column is for (parameter, step, body, component or joint names; none for sheet_rule).' },
    column: { type: 'string', description: 'config_set: the column\'s heading (a parameter\'s name, a step\'s name, "Plate Visible", "Sheet Metal Rule"...), or Name / Part Number / Description.' },
    value: { type: ['string', 'boolean'], description: 'config_set: the cell\'s new value.' },
    cells: { type: 'object', description: 'config_set: several cells at once, {column: value}.' },
    rules: { type: 'array', items: { type: 'string' }, description: 'config_rules: every rule, one string each ("W in 24..36", "if W > 24 then T = 3/4 in").' },
    csv: { type: 'string', description: 'config_paste: rows as CSV or tab separated text, with the heading line.' },
    component: { type: 'string', description: 'config_switch: an inserted design\'s component (its own configurations) instead of this design\'s.' },
  });
  const comp = T('component');
  comp.inputSchema.properties.action.enum.push('insert_configured', 'configuration');
  comp.description += ' "insert_configured": the design saved at path (.ac3d or .jdcad) put into this one as a component of its own, not linked (every step of its timeline, its own parameters - never shared with this design\'s), at configuration (default its Default) in parent; the bill of materials lists each inserted design\'s configuration as its own part number. "configuration": an inserted design\'s component switched to configuration (its rules checked first); without configuration it lists them.';
  // path is the component tool's own key (c114j): one description says both actions
  comp.inputSchema.properties.path.description = 'insert_design / derive (.ac3d) and insert_configured (.ac3d or .jdcad): the design file, an absolute path on this PC.';
  comp.inputSchema.properties.parent.description = 'paste / paste_new / insert_configured: the component the copy goes in ("top level"); new: the one the new component goes in; default the active one.';
  Object.assign(comp.inputSchema.properties, {
    configuration: { type: 'string', description: 'insert_configured / configuration: the configuration\'s name.' },
  });
  const ex = T('export');
  ex.inputSchema.properties.format.enum.push('configurations');
  ex.description += ' configurations: every configuration of the design (or the ones in configurations) built in turn and written to the folder at path, named "<design> <configuration>.step" (files: step, stl, flat_dxf - one DXF per sheet metal body, its name added when there are several); the design goes back to the configuration it showed. An existing file is only replaced with overwrite: true (skipped otherwise, and said).';
  Object.assign(ex.inputSchema.properties, {
    files: { type: 'array', items: { type: 'string', enum: ['step', 'stl', 'flat_dxf'] }, description: 'configurations: which files each configuration gets (default step).' },
    configurations: { type: 'array', items: { type: 'string' }, description: 'configurations: the configurations to export (default all).' },
  });
  T('get_state').description += ' configuration: the active configuration and the configurations (a configured design), and each inserted design\'s configuration.';
  const sp = T('set_parameter');
  sp.inputSchema.properties.kind.enum.push('text');
  sp.inputSchema.properties.kind.description = 'For a new user parameter (default length). text: words, not a number - quoted words (\'Galv\'), pieces joined by + (\'SR-\' + W + \'x\' + H) or plain words; used in part numbers as {Name}.';
}
// --- end 0.113.0 c114c ---

export const TOOL_NAMES = TOOLS.map((t) => t.name);
