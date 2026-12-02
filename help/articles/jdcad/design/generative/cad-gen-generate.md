---
program: jdcad
area: GENERATIVE DESIGN
kind: command
commands: [gen.generate]
keywords: [generate, solve, run, cancel]
related: [cad-guide-generative-design]
order: 160
---
# Generate

Generate makes every outcome of the study: each material with each manufacturing method, solved on this PC, two at a time.

## How to use it
1. Click **Generate** (in the ribbon or the GENERATE panel). If the study is not ready, a message says what is missing: preserve geometry, a constraint in each load case, and a load or gravity in each.
2. The panel lists each run with its bar and its step; click a run to see its shape converge in the canvas.
3. When every run ends the outcomes are kept with the design (one undo step) and EXPLORE shows them.

## Good to know
- **Cancel** in the panel stops the runs; outcomes already finished are kept, the rest are not.
- A run does not resume: saving or closing the design while it runs keeps only the outcomes already finished.
- Each outcome's numbers come from its shape studied again by static stress in every load case.

## Where it is
{{ui:GENERATIVE DESIGN › DEFINE › GENERATE}}

{{show:gen.generate}}
