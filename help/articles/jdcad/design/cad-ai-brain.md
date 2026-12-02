---
program: jdcad
area: DESIGN
kind: command
commands: [ai.brain]
keywords: [brain, ai, local ai, ask the ai, plain words, agent, change the design by words, change the takeoff by words, tool calls, undo the ai, lm studio]
related: [cad-guide-brain, suite-local-ai, cad-prefs, cad-guide-parameters, cad-guide-takeoff-overview]
order: 92
---
# Brain

Brain shows or hides the BRAIN panel. Type what you want done in plain words, and the brain, the big AI model on your own PC, looks at the design or the takeoff and does it with AlmostCAD's own tools. Every change it makes is one undo step. The brain is in the desktop app only.

## How to use it
1. Click **Brain**. The panel opens beside the browser. Click it again to close it.
2. The line under the title says which model answers, for example "qwen3.5-35b-a3b_moe · LM Studio on this PC, port 1234", or "the AI server at SHOP-PC:1234" for a machine on the shop's network. With no model named it says "The first model that fits": the brain picks one of the models loaded in LM Studio at each ask. A model that is only downloaded is never asked; load it in LM Studio with a 16384 context, or use Set Up Models…. The **Local AI…** button opens the page where you set the brain up: [Local AI](help:suite-local-ai).
3. Type what you want in the box at the bottom, for example "make W 30" or "set SA-3 to 14x10", and press Enter or click **Send**.
4. Watch the panel. Each thing the brain does is a line: your ask, each tool it calls with what it was given (the panel writes the tool's name, for example "set_parameter W → 30 in"), what came back, and its answer in words at the end. The brain's words show up as it writes them, in one line that grows. A line that says "Thinking…" shows while the model is only reasoning and has written nothing yet. When the step is finished, its own lines take the place of the growing one. A tool call is only run once it has arrived whole and passed the checks: a call that is still half written is never acted on. Point at a result line to read more of it.
5. When the brain is not sure, it asks you. The question shows above the box with **Answer** and **Skip**. Type your answer and press Enter. Skip, or Escape in the box, ends that ask.
6. **Stop** ends the ask at once, even in the middle of an answer: AlmostCAD drops the connection to LM Studio. The words the brain had written so far stay in the panel, and a **Stopped.** line follows them. What the brain changed so far stays, and Ctrl+Z takes it back one step at a time. Ctrl+Z works in the empty ask box too.

## What it can do
The brain gets a short list of tools for where you are:

| Workspace | Looks at | Changes |
| --- | --- | --- |
| DESIGN | the design: the timeline with each feature's own sizes, the bodies with their sizes and a duct's open ends, the sketches; one feature or body (weights in steel); a body's faces and edges; what a command takes; Fab Check | a sketch with its geometry; a feature (extrude, revolve, hole, fillet, chamfer, shell, box, a sheet metal flange, the duct fittings); a feature's inputs; a parameter; Undo |
| TAKEOFF | the takeoff: every run, box, air device, unit and room, with what feeds what; the problems the checks found; one item fitting by fitting | a run's size, system or height; a scope tag (drawing, floor, system, change order, user 1, user 2) on a run, box, air device or unit; a tee off a run; the heights worked out again; Undo |

It never saves, exports, deletes a run or removes the takeoff. Those stay yours.

## Modeling with it
The brain builds the way you would: a sketch, then a feature on it; a duct fitting on the open end of the one before. Asks that work:
- "Make a 24 x 12 plate, 1/8 thick" — a rectangle sketch on the floor, extruded 1/8".
- "Put four 3/8 holes in it, 1 inch in from each corner" — a sketch of four points on the plate's top face, then Hole.
- "Round the four vertical corners with a 1/2 radius" — Fillet on the edges along Z.
- "A 20 gauge galvanized base flange, 12 x 8", then "add a 2 inch flange on one of the long edges".
- "Run 20 feet of 24x12 supply duct", "put a transition down to 18x12 on the end", "then a 90 degree radius elbow", "cap the end" — each fitting connects to the open end of the one before.
- "Place a transition in between the 48x12 and the 36x12" — it goes on the open end of the 48x12. The 36x12 stays where it is: move it onto the transition's end yourself, or ask for a new 36x12 after the transition.

A plate given in inches is a solid; a gauge (20 ga) makes sheet metal. A size or gauge the ask leaves out is a question, not a guess. When a feature fails, the program takes it off again and the brain reads the reason; it may try again.

## Tips
- Name what you mean. "Set SA-3 to 14x10" works at once; "resize the duct" should make the brain ask which one: in both workspaces it is told to ask rather than pick, and to look before it changes anything.
- Sizes are written the way the drawing writes them: 16x12, 10Ø, 36x28 FO. A parameter name the design does not have, or a size, system or height you leave out, is a question, not a guess.
- A follow-up makes sense: the brain is reminded of your last six asks and its answers, so "and SA-4 too" works when the last answer said what was done.
- An ask that goes past twelve rounds, or the same mistake in a tool call twice, ends with a red line that says why.
- If nothing comes from LM Studio for the **Give up after** time (60 seconds at first; three minutes, or that time if it is longer, before the first word, while the model reads the conversation), the ask ends. The brain's words so far stay, and a red line says "<model> went quiet: nothing came from it for 60 seconds. What it wrote so far is kept above" (when nothing had come: "It may still be loading in LM Studio" instead of the last sentence), with the same message in a pop-up. If LM Studio hangs up in the middle of an answer, the line says "LM Studio stopped answering in the middle: what it wrote so far is kept above". Either way a call that was half written is dropped and never run. Change the time in {{ui:File › Preferences… › Local AI}}, in the **Give up after (seconds)** box: [Local AI](help:suite-local-ai).
- A server that does not stream still works: the whole answer shows at the end.
- A tool call's line shows what it was given in short ("add_feature hole → points h1, h2, h3 +1, dia 3/8 in"); point at it to see everything it was given.
- The brain waits while a command or a sketch is open. Finish or cancel it first.
- The panel floats: drag its title to move it, the chevron folds it to its title. Clicking **Brain** while it is folded unfolds it.
- Nothing from the design or a drawing leaves the shop: the model runs on this PC or a machine on your own network.

## Where it is
{{ui:DESIGN › UTILITIES › AI}} and {{ui:TAKEOFF › CHECK › AI}}

{{show:ai.brain}}
