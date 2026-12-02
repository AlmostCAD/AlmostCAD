---
program: jductcam
area: Patterns
kind: guide
commands: []
keywords: [v notch, notches, relief taper, witness nick, cutback, chamfer, bend line, entry chamfer, splay, tapers, nicks, setback]
related: [cam-end-connectors, cam-seams, cam-flat-patterns, cam-shop-rules]
order: 93
summary: The notches, tapers and nicks AlmostCAM adds to every flat pattern, and what controls each one.
---
# Notches, tapers and nicks

A developed blank is only the unfolded box. AlmostCAM then turns it into the outline the plasma table cuts, by adding the details your shop's cut files have. Each detail has a rule on Shop Standards.

## What gets added

| Detail | Where | What controls it |
| --- | --- | --- |
| V-notch | At every bend line along a connector edge. Its depth is the connector allowance, and its sides lean out by a splay angle. | The connector's allowance and the notch splay. |
| 45° entry chamfer | At the mouth of the notch on flange connectors (TDC and TDF). | The Flange entry chamfer rule. |
| Relief taper | At the end of every allowance strip where it meets a crossing edge. | The Seam relief taper rule. |
| End cutback | Flange strips are cut back from plain ends of the blank. | The connector's cutback and setback. |
| Witness nick | A tiny nick at each bend line on a raw edge, so the brake operator can line up the fold. | The Witness nick depth rule. |
| Seam setback | The Pittsburgh seam strips start back from a TDC or TDF edge. | The Flange seam setback rule. |

## Where the notches are not used

A Transition or Offset has no bends inside a panel, so its panels have tapers and cutbacks but no bend-line notches.

## How to check them

1. Open a flat pattern card on the Takeoff tab.
2. Look at the ends. Each V is a bend line.
3. Click a part on the Nest tab with SELECT to see its size.
4. For any detail that looks wrong, change the rule on Shop Standards, press SAVE & LOCK and look again.

## Tips

- A first article tells you more than the picture. Cut one, fold it and compare.
- Rules flagged VERIFY have not been proven on metal. On a new install that is all of them.
- The cut program follows the notched outline exactly. The cut program has no kerf compensation. See [What the program posts](help:cam-gcode-output).
- A shop can draw its own corner notch in the CORNER NOTCH DESIGNER on Shop Standards. See [Specs and Auto](help:cam-specs).
