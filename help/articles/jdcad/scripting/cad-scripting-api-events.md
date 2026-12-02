---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.events, events.on, events.off]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 135
---

# almost.events

Run when a design opens, saves or closes, the selection changes or a command ends.

## almost.events.on

Run fn when something happens: documentOpened, documentSaved, beforeClose, selectionChanged, commandFinished. Returns a function that stops it.

```
function on(event: 'documentOpened' | 'documentSaved' | 'beforeClose' | 'selectionChanged' | 'commandFinished', fn: (data: any) => any): () => void;
```

## almost.events.off

Stop every handler of an event.

```
function off(event: string): Promise<boolean>;
```

See also: [Scripting API reference](help:cad-scripting-api).
