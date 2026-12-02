---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.features, features.add, features.edit, features.remove, features.suppress, features.get, features.rename, features.marker]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 123
---

# almost.features

Features on the timeline: add one with a command and its inputs, change, delete, suppress, rename.

## almost.features.add

Add a feature with a command and its inputs ("extrude", "hole", "fillet", "sm.flange", "fr.insert", "duct.straight" ...): commands.describe lists a command's inputs. options: { name, keep_on_error }.

```
function add(command: string, inputs: object, options?: object): Promise<any>;
```

## almost.features.edit

Change a feature's inputs.

```
function edit(feature: string, inputs: object, options?: object): Promise<any>;
```

## almost.features.remove

Delete features.

```
function remove(features: string | string[]): Promise<any>;
```

## almost.features.suppress

Suppress features (false: unsuppress).

```
function suppress(features: string | string[], suppressed?: boolean): Promise<any>;
```

## almost.features.get

A feature's inputs and status.

```
function get(feature: string): Promise<any>;
```

## almost.features.rename

Give a feature a new name.

```
function rename(feature: string, name: string): Promise<any>;
```

## almost.features.marker

Move the timeline marker: { after, position, end }.

```
function marker(options: object): Promise<any>;
```

See also: [Scripting API reference](help:cad-scripting-api).
