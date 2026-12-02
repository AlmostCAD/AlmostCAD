---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.tools, tools.call]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 138
---

# almost.tools

Any AI-control tool by its name.

## almost.tools.call

Any AI-control tool by its name with its parameters (the tools the AI apps use; "scripts" is not one a script can call). A tool that reads or writes a file by its path is refused unless the person picked that file or its folder for this script (almost.files.open, almost.files.save, the folder a save asked for).

```
function call(tool: string, params?: object): Promise<any>;
```

See also: [Scripting API reference](help:cad-scripting-api).
