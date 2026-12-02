---
program: jdcad
area: DESIGN
kind: guide
commands: [scripts.dialog]
keywords: [make an add-in, addin, own command, ribbon button, dialog fields, selection, events, manifest.json, run on startup, network permission, bolt circle, plate marker]
related: [cad-scripts-dialog, cad-guide-writing-scripts, cad-scripting-api-ui, cad-scripting-api-events, cad-scripting-api-types]
order: 113
---
# Making an add-in

An add-in puts commands of your own on the ribbon. Each one can open a dialog built like AlmostCAD's own, with value boxes that take expressions and parameters and selection boxes you pick in the canvas. The two samples, Bolt Circle and Plate Marker, are add-ins: open them with **Edit** to see a whole one.

## Start one
1. Press {{key:Shift+S}}, click the **Add-Ins** tab, click **Create…** and give it a name.
2. Edit the .js file and save it. Click **Run**: its commands go on the ribbon. Tick **Run on Startup** to have it start every time AlmostCAD starts.

## The manifest
manifest.json describes the add-in:

```
{
  "name": "Bolt Circle",
  "type": "addin",
  "version": "1.0.0",
  "description": "Holes evenly spaced on a bolt circle.",
  "author": "Your shop",
  "main": "Bolt Circle.js",
  "commands": [{ "id": "boltCircle", "label": "Bolt Circle" }]
}
```

The name must be the folder's name. Optional: "permissions": ["network"] (the person is asked once), "needs": ["sketch-text"] (grayed with why where sketch Text is missing), and "timeLimitSeconds" (5 to 600, 60 when left out).

## run and stop
`run()` is called when the add-in starts; it adds the commands. Wait for each `addCommand` with `await`: a command that is refused (a tab that is not there, an id taken) stops the add-in from starting, and the message names the file and line. A call left without `await` that is refused while `run()` is still going does the same; refused after that, it shows the message and a line under the add-in in the Scripts and Add-Ins window. `stop()` is called when it stops (it has 5 seconds); its commands come off the ribbon by themselves.

```
async function run() {
  await almost.ui.addCommand({
    id: 'boltCircle', label: 'Bolt Circle',
    tooltip: 'Holes evenly spaced on a bolt circle.',
    icon: '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="10" fill="none" stroke="#7a8794"/></svg>',
    tab: 'utilities', group: 'ADD-INS',
    run: async () => { /* what the command does */ },
  });
}
```

- **tab**: solid, sheet, steel, duct or utilities (the default). **group**: a group in that tab, or a new one ("ADD-INS" by default).
- **icon**: an SVG drawing on a 32 x 32 grid made of paths, lines, circles, ellipses, rectangles and groups. Anything that runs or links (scripts, links, styles, pictures) is refused. Left out, the command gets a plain add-in picture.
- Each click of the command is one undo step named after it, however many changes it makes.

## A dialog
```
const v = await almost.ui.dialog({
  title: 'Bolt Circle',
  fields: [
    { id: 'plane', label: 'Face or Plane', type: 'selection', select: ['face', 'plane'], prompt: 'Select a flat face or a plane' },
    { id: 'boltDia', label: 'Bolt Circle Diameter', type: 'length', value: '4 in' },
    { id: 'count', label: 'Number of Holes', type: 'count', value: 6 },
    { id: 'make', label: 'Make', type: 'choice', options: ['sketch', 'holes'] },
  ],
  validate: (v) => (v.count >= 2 ? null : 'Give at least 2 holes'),
});
if (!v) return;   // Cancel
```

- Field types: length (inches), angle (degrees), count, number, choice, check, text and selection. A selection takes face, edge, vertex, body, sketchCurve, sketchPoint, profile, plane or axis; `multiple: true` takes more than one, `optional: true` may stay empty.
- OK gives the values: numbers in inches and degrees, picks as references with where they were picked (a face's middle and the way it faces, a round edge's center and radius). `v.$expr` has each number as it was typed, so a parameter stays a parameter: `diameter: v.$expr.boltDia`.
- `validate` runs as the person types. Its words show in the dialog and OK stays off until it returns nothing. Cancel, Escape or another command gives `null`.

## Events
```
almost.events.on('documentSaved', (d) => console.log('saved', d.name));
```
The events are documentOpened, documentSaved, beforeClose (AlmostCAD waits up to 3 seconds for it), selectionChanged and commandFinished. Each handler's changes are one undo step.

## Messages, questions and files
`almost.ui.toast('Done', 'ok')`, `await almost.ui.confirm('Replace?', 'Replace the old marks?')`, `await almost.files.open({ filters: ['csv'] })` and `await almost.files.save({ name: 'holes.csv', text })`. The file windows are the person's choice: an add-in reaches no other file.

See also: [Writing a script](help:cad-guide-writing-scripts), [almost.ui](help:cad-scripting-api-ui), [almost.events](help:cad-scripting-api-events), [Shapes the calls take](help:cad-scripting-api-types).
