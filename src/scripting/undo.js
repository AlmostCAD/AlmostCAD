// Scripts and add-ins (0.113.0 c115a): every change a script command makes is ONE undo step, however many calls it
// makes. The design's history keeps a whole snapshot per step (src/doc/document.js History), so the steps a command
// pushed fold into the first of them: that one holds the design as it was before the command, and undoing it takes the
// whole command back. Pure (a History-like { undoStack, redoStack }).

/** Where a group starts: the step on top of the history now (null: none yet) and how many there are. */
export function beginGroup(history) {
  const s = history.undoStack;
  return { history, top: s.length ? s[s.length - 1] : null, n: s.length };
}

/**
 * The steps pushed since `token` folded into one, named `label`. -> how many steps were folded (0: nothing was changed;
 * 1: the one step is only renamed). A history that lost the start of the group (undone past it, or its oldest steps
 * dropped at the limit) is left as it is.
 */
export function endGroup(token, label) {
  const s = token.history.undoStack;
  let from;
  if (token.top === null) from = 0;
  else {
    const k = s.lastIndexOf(token.top);
    if (k < 0) return 0;
    from = k + 1;
  }
  const n = s.length - from;
  if (n <= 0) return 0;
  const first = s[from];
  s.splice(from + 1);
  if (label) first.label = label;
  return n;
}
