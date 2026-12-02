---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.commands, commands.list, commands.describe]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 124
---

# almost.commands

The commands features.add takes, and each one's inputs.

## almost.commands.list

Every command features.add takes, by group.

```
function list(): Promise<any>;
```

## almost.commands.describe

A command's inputs: their ids, kinds, defaults and choices.

```
function describe(command: string): Promise<any>;
```

See also: [Scripting API reference](help:cad-scripting-api).
