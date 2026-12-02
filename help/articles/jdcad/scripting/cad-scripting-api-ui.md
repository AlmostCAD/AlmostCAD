---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.ui, ui.addCommand, ui.removeCommand, ui.dialog, ui.toast, ui.confirm]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 134
---

# almost.ui

Commands on the ribbon, dialogs, messages and questions (add-ins).

## almost.ui.addCommand

Put a command on the ribbon (add-ins). It comes off again when the add-in stops. Returns its command id.

```
function addCommand(spec: CommandSpec): Promise<string>;
```

## almost.ui.removeCommand

Take one of the add-in's commands off the ribbon.

```
function removeCommand(id: string): Promise<boolean>;
```

## almost.ui.dialog

A dialog built like AlmostCAD's own (number boxes take expressions and parameters, selection boxes pick in the canvas). Resolves the values on OK, null on Cancel. validate(values) runs as the person types (a selection's picks as [{ kind }]): return the words that say what to fix (OK stays off), or null.

```
function dialog(spec: { title: string; fields: Field[]; okLabel?: string; note?: string; validate?: (values: { [id: string]: any }) => string | null }): Promise<DialogValues | null>;
```

## almost.ui.toast

A short message at the bottom of the window: kind "info", "ok", "warn" or "error".

```
function toast(text: string, kind?: 'info' | 'ok' | 'warn' | 'error', ms?: number): Promise<boolean>;
```

## almost.ui.confirm

A question with OK (or okLabel) and Cancel: true for OK.

```
function confirm(title: string, text: string, okLabel?: string): Promise<boolean>;
```

See also: [Scripting API reference](help:cad-scripting-api).
