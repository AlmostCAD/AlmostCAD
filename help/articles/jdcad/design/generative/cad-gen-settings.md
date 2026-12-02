---
program: jdcad
area: GENERATIVE DESIGN
kind: command
commands: [gen.settings]
keywords: [resolution, steps, iterations, coarse, fine]
related: [cad-guide-generative-design]
order: 20
---
# Study Settings

Study Settings sets how fine the design space is cut for the solver and the most steps each outcome takes.

## How to use it
1. Click **Study Settings**.
2. Pick the **Resolution**: **Coarse** (about 1,200 bricks of six elements each: the quickest), **Medium** (about 2,500) or **Fine** (about 5,000: follows thin members closer and takes several times longer).
3. Type **Steps (most)**: 5 to 200 (40 in a new study).
4. Click **OK**.

## Good to know
- After its steps an outcome is cut, studied again by static stress, and, with Minimize Mass, when its safety factor is more than 2% off the one asked (or it moves more than the displacement limit), given more or less mass and solved again, up to eight more times. The lightest try that meets the ask is kept. The solve time says it all.

## Where it is
{{ui:GENERATIVE DESIGN › DEFINE › STUDY}}

{{show:gen.settings}}
