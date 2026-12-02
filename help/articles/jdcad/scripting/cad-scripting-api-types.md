---
program: jdcad
area: DESIGN
kind: reference
keywords: [Ref, PickRef, Field, CommandSpec, DialogValues, Vec3, dialog fields]
related: [cad-scripting-api, cad-guide-making-addins]
order: 140
---

# Shapes the calls take

What a reference, a pick, a dialog field and a command look like in a script.

## Ref

A reference to something in the design, as calls take it and as picks come back.

```
type Ref =
  | string                                            // "XY", "XZ", "YZ", "X", "Y", "Z", a body's or a sketch's name
  | { body: string; face?: number | { near?: Vec3; normal?: Vec3 }; edge?: number | { near?: Vec3 }; vertex?: number | Vec3; end?: string; near?: Vec3 }
  | { sketch: string; region?: number | 'all' | 'outer'; curve?: string; point?: string }
  | { plane: string } | { axis: string } | { point: Vec3 };
```

## Vec3

A point or a direction in the model: [x, y, z] in inches.

```
type Vec3 = [number, number, number];
```

## PickRef

A pick a dialog's selection field (or almost.selection.get) hands back.

```
interface PickRef {
  body?: string; face?: number; edge?: number; vertex?: number; sketch?: string; curve?: string; component?: string;
  /** A sketch point: its sketch point id and where it is; a profile: its region number in the sketch. */
  at?: Vec3; region?: number;
  /** A construction plane or axis by name. */
  plane?: string; axis?: string;
  /** Where it was picked. */
  point?: Vec3;
  /** A face: its kind ("PLANE", "CYLINDER" ...), its middle and, flat, the way it faces. A round edge: its center and radius. */
  type?: string; center?: Vec3; normal?: Vec3; radius?: number;
}
```

## Field

One field of an add-in's dialog.

```
interface Field {
  /** The name its value comes back under. */
  id: string;
  /** The words beside it. */
  label: string;
  /** length (inches), angle (degrees), count (a whole number), number, choice (a list), check (a check box), text, or selection (picks in the canvas). */
  type: 'length' | 'angle' | 'count' | 'number' | 'choice' | 'check' | 'text' | 'selection';
  /** What it starts with: "1/2 in", "30 deg", a parameter or an expression ("W / 2"); a number is inches or degrees. */
  value?: string | number | boolean;
  /** A choice's entries. */
  options?: Array<string | { value: string; label: string }>;
  /** A selection's kinds: face, edge, vertex, body, sketchCurve, sketchPoint, profile, plane, axis. */
  select?: string[];
  /** A selection takes more than one pick. */
  multiple?: boolean;
  /** A selection may be left empty. */
  optional?: boolean;
  /** A selection's prompt ("Select a flat face"). */
  prompt?: string;
  /** What the field is for, when pointed at. */
  tooltip?: string;
}
```

## DialogValues

A dialog's values: numbers in inches / degrees, choices and text as strings, checks as true / false, selections as PickRef[]. $expr has each number field as it was typed.

```
type DialogValues = { [id: string]: any; $expr: { [id: string]: string } };
```

## CommandSpec

What a command put on the ribbon takes.

```
interface CommandSpec {
  /** Its id inside the add-in (letters, digits, _ - .). */
  id: string;
  label: string;
  /** One sentence: what it does (its tooltip). */
  tooltip?: string;
  /** Its picture: an SVG drawing (viewBox 0 0 32 32; paths, lines, circles, rectangles). Left out: a plain add-in icon. */
  icon?: string;
  /** The DESIGN tab it goes on: "solid", "sheet", "steel", "duct" or "utilities" (the default). */
  tab?: string;
  /** The group in that tab: one there, or a new one (default "ADD-INS"). */
  group?: string;
  /** What the command does when clicked. Its changes to the design are one undo step named after it. */
  run: () => any;
}
```

See also: [Scripting API reference](help:cad-scripting-api).
