// Help's "Show me" for the new programs (the AlmostPDF and AlmostVector previews): the program draws its own buttons on a canvas
// in an iframe, so the host page asks it where a command's button is (its accessibility tree, through its control channel) and
// rings that place with the suite's own ring and callout (the JD PDF kit's showme.js), over the iframe.
//   matchCommand(commands, { id, label })  the program's command Help means (Help names the classic program's ids and labels)
//   locate({ find, label, menu })          where its button is: { rect, how: 'button' | 'menu' } (rect in the program's points)
//   showText(cmd, where)                    the callout's words
//   pageBox(frameRect, rect, scale)         that place in the host page's pixels
//   cornersOf(control)                      a ui.find answer ([left, top, width, height]) with its rect as corners
// Pure (Node-tested in test/preview-showme.test.mjs); the ring itself is showme.js (ringOver).

/** A label as compared: no case, no trailing dots or ellipsis, & as and, only letters and digits between single spaces. */
export const norm = (s) => String(s || '').toLowerCase().replace(/…|\.\.\./g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
/** An id's last part as compared: "edit.select_all", "select-all" and "selectAll" are the same. */
const idPart = (s) => String(s || '').split(/[.:]/).pop().toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * The program's command (of `commands`: { id, label, menu?, shortcut?, enabled? }) Help asks for: its own id, the same label,
 * or the same last part of the id (classic `redo` is `edit.redo`). A last part two commands share needs the label. -> the
 * command or null.
 */
export function matchCommand(commands, { id = '', label = '' } = {}) {
  const list = (Array.isArray(commands) ? commands : []).filter((c) => c && c.id && c.label);
  const exact = list.find((c) => c.id === id);
  if (exact) return exact;
  if (label) {
    const byLabel = list.filter((c) => norm(c.label) === norm(label));
    if (byLabel.length) return byLabel[0];
  }
  const part = idPart(id);
  const byId = part ? list.filter((c) => idPart(c.id) === part) : [];
  return byId.length === 1 ? byId[0] : null;
}

const area = (r) => (Array.isArray(r) && r.length === 4 ? Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]) : 0);
/** The widget of `widgets` (the program's ui.inspect rows) named `label` on screen: the name itself, or a name that starts with it and a space or a colon. */
export function pickWidget(widgets, label) {
  const want = norm(label);
  if (!want) return null;
  const shown = (Array.isArray(widgets) ? widgets : []).filter((w) => w && area(w.rect) >= 4);
  const named = (w) => norm(w.label || w.name);
  const exact = shown.filter((w) => named(w) === want);
  const starts = shown.filter((w) => named(w).startsWith(`${want} `));
  const best = (rows) => rows.find((w) => w.enabled !== false && w.clickable !== false) || rows[0] || null;
  return best(exact) || best(starts);
}

/** A control as ui.find describes it, its rect as the corners [x0, y0, x1, y1] the rest of this file takes (ui.find gives [left, top, width, height]). */
export function cornersOf(w) {
  const r = w && Array.isArray(w.rect) && w.rect.length === 4 ? w.rect.map(Number) : null;
  return { ...w, rect: r && r.every(Number.isFinite) ? [r[0], r[1], r[0] + r[2], r[1] + r[3]] : null };
}

/**
 * Where the button is: `find(text)` -> the program's widgets whose name holds the text. The button itself when it is on screen,
 * else its menu's name on the menu bar. -> { rect, how: 'button' } | { rect, how: 'menu', menu } | null
 */
export async function locate({ find, label, menu = '' }) {
  const btn = pickWidget(await find(String(label).replace(/…|\.\.\.$/g, '')), label);
  if (btn) return { rect: btn.rect, how: 'button' };
  const top = String(menu || '').split(/\s*[›>]\s*/)[0];
  if (top) {
    const m = pickWidget(await find(top), top);
    if (m) return { rect: m.rect, how: 'menu', menu: top };
  }
  return null;
}

/** The callout: { title, text }. */
export function showText(cmd, where) {
  const label = String(cmd.label || '').replace(/…$/, '');
  const keys = cmd.shortcut || cmd.keys || '';
  if (where && where.how === 'menu') return { title: label, text: `Click ${where.menu}, then ${label}${keys ? ` (or press ${keys})` : ''}` };
  const place = cmd.menu ? `In the ${String(cmd.menu).split(/\s*[›>]\s*/)[0]} menu, and here` : 'Here';
  return { title: label, text: `${place}${keys ? ` · ${keys}` : ''}` };
}

/** `rect` (the program's points, [x0, y0, x1, y1] from the iframe's top-left) in the host page's pixels, `scale` CSS px a point. */
export function pageBox(frameRect, rect, scale = 1) {
  const k = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return { left: frameRect.left + rect[0] * k, top: frameRect.top + rect[1] * k, width: Math.max(2, (rect[2] - rect[0]) * k), height: Math.max(2, (rect[3] - rect[1]) * k) };
}

