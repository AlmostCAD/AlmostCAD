---
program: jdcad
area: DESIGN
kind: command
commands: [sk.explodeText]
keywords: [explode text, text to curves, text to lines, outline text]
related: [cad-sk-text, cad-sk-conic, cad-guide-sketch-curves-text]
order: 131
---
# Explode Text

Explode Text turns a text into ordinary sketch curves: each letter's outline becomes lines and conic curves that share their corner points. Use it to change a letter by hand.

## How to use it
1. In a sketch, pick the text, or pick nothing.
2. Click **Explode Text**. It is in the menu under **MODIFY** in the SKETCH tab.
3. With nothing picked, click a text.

A message says how many lines and curves the text became. It is one step: {{key:Ctrl+Z}} gives the text back.

## What you get
- Straight edges become lines; curved edges become conic curves with Rho 0.5, the letters' own curves exactly.
- The text's frame and its height parameter go.
- Shop Single Stroke text becomes lines.

The letters still make the same profiles, with their holes.

## Where it is
{{ui:DESIGN › SKETCH › MODIFY}} (open the menu under the group name)

{{show:sk.explodeText}}
