---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.net, net.fetch]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 137
---

# almost.net

The network, for an add-in that asks for it and is allowed.

## almost.net.fetch

One web request, for an add-in whose manifest.json asks for "network" and that the person allowed: { status, ok, headers, text }.

```
function fetch(url: string, options?: { method?: string; headers?: { [k: string]: string }; body?: string }): Promise<{ status: number; ok: boolean; headers: { [k: string]: string }; text: string }>;
```

See also: [Scripting API reference](help:cad-scripting-api).
