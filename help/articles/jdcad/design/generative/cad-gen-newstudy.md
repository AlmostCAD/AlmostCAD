---
program: jdcad
area: GENERATIVE DESIGN
kind: command
commands: [gen.newStudy]
keywords: [generative study, generative design, new study, topology]
related: [cad-guide-generative-design]
order: 10
---
# New Generative Study

New Generative Study makes a generative study of the design and makes it the active one. A design can keep several studies; the browser's radio picks the one shown.

## How to use it
1. Open **GENERATIVE DESIGN** from the workspace menu (it comes right after SIMULATION).
2. Click **New Generative Study**.
3. The study starts with **Load case 1**, the material A36 steel, the Unrestricted method and the objective Minimize Mass with a safety factor of 2. The GENERATE panel says what is still missing.

## Good to know
- Rename a study by double-clicking its name in the browser; right-click it to activate, rename or delete it.
- Every change to a study is one undo step.

## Where it is
{{ui:GENERATIVE DESIGN › DEFINE › STUDY}}

{{show:gen.newStudy}}
