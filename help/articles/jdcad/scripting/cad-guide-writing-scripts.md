---
program: jdcad
area: DESIGN
kind: guide
commands: [scripts.dialog, scripts.textCommands]
keywords: [write a script, javascript, automate, macro, almost object, run, undo, transaction, parameters in scripts, almost.d.ts]
related: [cad-scripts-dialog, cad-scripts-textcommands, cad-guide-making-addins, cad-scripting-api]
order: 112
---
# Writing a script

A script is a short JavaScript program that does a job in the design for you: a plate with its holes, a run of parameters, a check that prints what it finds. It works with the same operations the AI-control tools use, through one object called `almost`.

## Start one
1. Press {{key:Shift+S}} (or {{ui:UTILITIES › ADD-INS › Scripts and Add-Ins}}) and stay on the **Scripts** tab.
2. Click **Create…**, give it a name and click **OK**. AlmostCAD makes its folder with a manifest.json, the .js file (a template full of comments) and almost.d.ts, and opens the .js in your editor.
3. Write your code, save the file, and click **Run**.

## What a script looks like
The code at the top of the file runs first; then, when the file has a `run` function, AlmostCAD calls it. `run` can be `async`, and every call on `almost` is waited for with `await`.

```
async function run() {
  await almost.parameters.set('PW', '6 in', 'plate width');
  const sk = await almost.sketch.create({
    plane: 'XY',
    geometry: [{ type: 'rectangle', id: 'p', corner: 'origin', size: ['PW', 4] }],
  });
  await almost.features.add('extrude', { profiles: { sketch: sk.sketch }, d1: '1/2 in', op: 'new' });
  console.log('plate made');
  return (await almost.state()).bodies.length;
}
```

- Lengths are inches and angles degrees unless you write the units ("50 mm", "2 ft", "30 deg"). Z is up.
- A length can be a parameter or an expression ("PW / 2"): the feature then follows the parameter, as one made by hand does.
- `almost.commands.describe('hole')` tells you a command's inputs; `almost.state()` lists the timeline, bodies, sketches and parameters.
- What `run` returns shows in a message when it ends; `console.log` lines go to the [Text Commands](cmd:scripts.textCommands) panel.

## One undo step
Everything one run changes is ONE undo step named after the script: Ctrl+Z takes the whole run back. To give part of the work its own step, wrap it:

```
await almost.transaction('Add the holes', async () => {
  // these changes are one step of their own
});
```

## When something is wrong
A call that cannot do what it was asked throws an error in plain words ("No body named "Plate1" (get_state lists the bodies)"). If your script does not catch it, the run stops, and a message names the file and line. What it changed before that stays, as one undo step.

A script can reach only `almost`. It cannot read or write a file by a path of its own: it reaches the files the person picks for it (`almost.files.open` and `almost.files.save` open a file window), and a path given to `almost.document.save`, `almost.document.open`, `almost.exportFile` or `almost.drawings.exportFile` opens a window too (a folder window for a save, keeping the file's name; the design to open). `almost.tools.call` with a tool that reads or writes a file by its path is refused unless the person picked that file or its folder for the script. A script cannot start programs. It reaches the network only when its manifest.json asks for it and you allow it. A call that runs longer than its time limit (60 seconds) is stopped.

A syntax error names the file, the line and the column ("Plate Maker.js, line 2, column 13: Unexpected token ';'"); a call that is refused names the file and the line of the call.

## Ask the AI to run one
The AI-control tools can list your scripts and run one by its name, but only when you have asked for that script to run, the same rule as saving.

## Try a line first
The [Text Commands](cmd:scripts.textCommands) panel runs one line at a time with the same `almost`: handy to see what a call answers before you put it in a script.

See also: [Making an add-in](help:cad-guide-making-addins), [Scripting API reference](help:cad-scripting-api), [Shapes the calls take](help:cad-scripting-api-types).
