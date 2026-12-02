---
program: jdcad
area: CUT
kind: command
commands: [cut.renest]
keywords: [re-nest, renest, update nest, out of date]
related: [cad-guide-cut-nesting, cad-cut-nest]
order: 31
---
# Nest Again

Nest Again nests the out-of-date nests again with the settings they were made with. When none is out of date, every nest is made again.

## When a nest is out of date
- A part changed in the design (a flange made taller, a hole moved).
- A part's quantity, rotation rule or priority changed.
- A part of that material and thickness was added or taken off the list.
- A part's thickness or material changed in the design (its thickness From the design): it is nested in its new material and thickness, and a nest left with no parts is taken away.

The NEST panel says **Out of date** with the reason and has a **Nest Again** button; the nest's browser row shows a warning. Programs, the Toolpath Check and the AI's program are not made from an out-of-date nest.

A part whose body or sketch is no longer in the design does not make its nest out of date: it is left out of the programs, and Write Programs says which parts were left out. A sheet with nothing left to cut is refused.

## How to use it
Click {{ui:CUT > NEST > NEST > Nest Again}}, the panel's **Nest Again**, or right-click a nest in the browser and pick **Nest Again**.
