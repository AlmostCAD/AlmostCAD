---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.files, files.open, files.save]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 136
---

# almost.files

Files the person picks to read or save.

## almost.files.open

A file the person picks: { name, path, text }, or null when they cancel. filters: ["csv", "txt"].

```
function open(options?: { filters?: Array<string | { name: string; extensions: string[] }> }): Promise<{ name: string; path: string | null; text: string } | null>;
```

## almost.files.save

Save text to a file the person picks: { name, path }, or null when they cancel.

```
function save(options: { name?: string; text: string; filters?: Array<string | { name: string; extensions: string[] }> }): Promise<{ name: string | null; path: string | null } | null>;
```

See also: [Scripting API reference](help:cad-scripting-api).
