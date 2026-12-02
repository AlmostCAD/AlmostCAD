---
program: jdcad
area: DESIGN
kind: command
commands: [fr.trimTo]
keywords: [butt joint, trim to, extend to, cut to fit]
related: [cad-guide-steel-frames, cad-fr-trimface, cad-fr-notch, cad-fr-insert]
order: 50
---
# Trim to Member

Trim to Member butts members against another member: their ends are trimmed or extended to its face.

## How to use it
1. Click **Trim to Member**.
2. Click the **Members to Trim** ("Select members to trim / extend"). You can pick several.
3. Click the **Trim to Member** they butt against ("Select the member they butt against").
4. Type a **Gap** if you want one. Starts at 0.
5. Click OK.

## Tips
- A member that stops short is extended to the face; one that runs past is cut back.
- To trim to a flat face or a plane instead, use [Trim/Extend to Face](cmd:fr.trimFace).
- To cut a pocket where one tube crosses another, use [Notch](cmd:fr.notch).

## Where it is
{{ui:DESIGN › STEEL › MODIFY}}

{{show:fr.trimTo}}
