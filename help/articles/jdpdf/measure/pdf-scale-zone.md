---
program: jdpdf
area: MEASURE
kind: command
commands: [scale-zone]
keywords: [viewport, detail at different scale, second scale, named scale area]
related: [pdf-guide-scale-zones, pdf-set-scale, pdf-guide-measuring]
order: 62
---
# Scale Zone

Marks a part of a sheet that is drawn at a different scale, such as an enlarged plan or a detail, and gives it its own scale.

## How to use it
1. Pick **Zone** in the SCALE group on the MEASURE tab.
2. Drag a box round the detail.
3. In the **Scale Zone** box, type a **Name** (like Detail A or Enlarged plan) and set the scale. See [Set Scale](cmd:set-scale) for the fields.
4. Choose whether to re-measure measurements already inside the zone, and click **Set Scale**.
5. To change a zone, click inside it with the Zone tool. The box has **Remove Zone**.

## Tips
- While you measure, the zones show as dashed boxes with their name and scale.
- A measurement takes the scale of the **innermost** zone around its first point, otherwise the page's scale.
- Zones are saved with the file and show up in other PDF programs as viewports.
- Full steps in [Scale zones](help:pdf-guide-scale-zones).

## Where it is
{{ui:MEASURE › SCALE}}
On the ribbon the button is labeled **Zone**.

{{show:scale-zone}}
