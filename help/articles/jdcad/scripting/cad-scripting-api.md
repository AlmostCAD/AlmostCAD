---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost, info, state, snapshot, measure, bom, cutList, fabCheck, exportFile, undo, redo, evaluate, transaction, sleep]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 121
---

# almost

The design as a whole: what is in it, pictures, measuring, the bill of materials, exports, undo, expressions, transactions.

## almost.info

Who is running: { name, kind ("script", "addin" or "console"), version, app, capabilities, events }.

```
const info: { name: string; kind: string; version: string | null; app: string | null; capabilities: string[]; events: string[] };
```

## almost.state

The design: its timeline, bodies, sketches, components, parameters, drawings and what is picked (the get_state answer).

```
function state(): Promise<any>;
```

## almost.snapshot

A picture of the design: { view: "iso" | "front" | "top" ..., width, height }.

```
function snapshot(options?: object): Promise<any>;
```

## almost.measure

The distance, angle or size between one or two things.

```
function measure(a: Ref, b?: Ref): Promise<any>;
```

## almost.bom

The bill of materials.

```
function bom(): Promise<any>;
```

## almost.cutList

The steel cut list.

```
function cutList(): Promise<any>;
```

## almost.fabCheck

What the shop cannot make as drawn: { interference: true }.

```
function fabCheck(options?: object): Promise<any>;
```

## almost.exportFile

Write a file: { format: "step" | "stl" | "flat_dxf" | "sketch_dxf" | "cut_list_csv" | "bom_csv" ..., path, overwrite }. The person picks the folder (path gives the file's name), unless they picked it for this script already.

```
function exportFile(options: object): Promise<any>;
```

## almost.undo

Take back steps of the design's history.

```
function undo(steps?: number): Promise<any>;
```

## almost.redo

Do again what was taken back.

```
function redo(steps?: number): Promise<any>;
```

## almost.evaluate

A length or angle typed the way a dialog takes it ("1 1/2 in", "W / 2", "30 deg") worked out: inches or degrees.

```
function evaluate(expression: string, kind?: 'length' | 'angle' | 'count' | 'scalar'): Promise<number>;
```

## almost.transaction

Make every change fn makes ONE undo step called label (a script's or command's other changes stay one step of their own). Returns what fn returns.

```
function transaction<T>(label: string, fn: () => Promise<T> | T): Promise<T>;
```

## almost.sleep

Wait ms milliseconds.

```
function sleep(ms: number): Promise<void>;
```

See also: [Scripting API reference](help:cad-scripting-api).
