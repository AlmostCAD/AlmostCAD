// A timeline that survives edits (0.103.0): the names the geometry engine gives faces ("extrude_ab12.s.l3", see
// src/kernel/history.js) said in shop words ("Extrude1, side of line 3"), and the message a step gives when a pick of it
// is gone or was found twice over ("Fillet2: 1 of 6 edges is gone: the edge of Extrude1 between the side of line 2 and
// the side of line 3 (line 3 was deleted from Sketch1). 5 edges were filleted."). Pure: it reads the document's
// features (their ids, names, sketches) and nothing else, so Node tests run it as it is.

/** The step a name was made by (its id is the start of the name), or null when that step is no longer in the design. */
export function stepOf(doc, name) {
  if (typeof name !== 'string') return null;
  let best = null;
  for (const f of doc?.features || []) if (name.startsWith(`${f.id}.`) && (!best || f.id.length > best.id.length)) best = f;
  return best;
}

/** A sketch curve's id in words: l3 -> line 3, a5 -> arc 5, c2 -> circle 2, s4 -> spline 4 (a box's sides 1-4). */
export function curveWords(src) {
  const m = /^([lacsb])(\d+)$/.exec(String(src || ''));
  if (!m) return src === 'c' ? 'round side' : 'a sketch curve';
  return `${{ l: 'line', a: 'arc', c: 'circle', s: 'spline', b: 'side' }[m[1]]} ${m[2]}`;
}

const SIDE_WORDS = { in: 'inside', out: 'outside', e0: 'end', e1: 'end', start: 'start', end: 'edge' };

/** What is inside the outer brackets of "<x>(<inside>)" (balanced), or null. */
function inner(text, at) {
  if (text[at] !== '(') return null;
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return text.slice(at + 1, i);
  }
  return null;
}
/** "a|b" at the top level of a bracket's inside: [a, b] (names hold brackets and bars of their own). */
function splitPair(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') depth--;
    else if (text[i] === '|' && depth === 0) return [text.slice(0, i), text.slice(i + 1)];
  }
  return [text, text];
}

/**
 * The words for one face name: "<step name>, <what>" ("Extrude1, side of line 3", "Hole1, wall of the hole at point 7",
 * "Fillet2, round", "Flange1, wall, outside"). own: leave the step's name off (the edge words name it once).
 */
export function nameWords(doc, name, { own = false } = {}) {
  if (typeof name !== 'string' || !name || name === '?') return 'a face';
  const f = stepOf(doc, name);
  const step = f ? f.name || f.id : 'a deleted step';
  const role = f ? name.slice(f.id.length + 1) : name.slice(name.indexOf('.') + 1);
  const what = roleWords(doc, f, role);
  return own ? what : `${step}, ${what}`;
}

function roleWords(doc, f, role) {
  let m;
  if ((m = /^s\.(.+)$/.exec(role))) return `side of ${curveWords(m[1])}`;
  if (role.startsWith('s(')) return 'side wall';
  if ((m = /^(start|end)(\d*)$/.exec(role))) return m[2] ? `${m[1]} of side ${m[2]}` : m[1];
  if ((m = /^h\.(.+)\.((?:cb\.)?(?:wall|top|floor)|tip|cs)$/.exec(role))) {
    const part = { wall: 'wall', top: 'top', floor: 'floor', tip: 'drill point', cs: 'countersink', 'cb.wall': 'counterbore wall', 'cb.top': 'counterbore top', 'cb.floor': 'counterbore floor' }[m[2]] || m[2];
    const key = m[1];
    const pt = /^\(.+:p(\d+)\)$/.exec(key);
    const ix = /^i(\d+)$/.exec(key);
    return pt ? `${part} of the hole at point ${pt[1]}` : ix ? `${part} of hole ${Number(ix[1]) + 1}` : part;
  }
  if (role.startsWith('f(')) return 'round';
  if (role.startsWith('c(')) return 'chamfer';
  if (role.startsWith('in(')) return 'inside wall';
  if (role.startsWith('m(')) return `mirrored ${nameWords(doc, inner(role, 1) || '', { own: true })}`;
  if ((m = /^c(\d+)\(/.exec(role))) return `copy ${m[1]} of the ${nameWords(doc, inner(role, m[0].length - 1) || '', { own: true })}`;
  if ((m = /^(?:w[^.]+|cc(\d))\.([bl])(\d+)\.(\w+)$/.exec(role))) {
    const part = m[2] === 'b' ? 'bend' : f?.type === 'smHem' ? 'leg' : 'wall';
    const side = SIDE_WORDS[m[4]] || m[4];
    return m[1] ? `wall ${m[1]}, ${part}, ${side}` : `${part}, ${side}`;
  }
  if (/^w[^.]+\.miter$/.test(role)) return 'miter';
  if ((m = /^cc(\d)\.end$/.exec(role))) return `end of wall ${m[1]}`;
  if (role === 'relief') return 'corner relief';
  if (role === 'rip') return 'rip';
  return 'face';
}

/**
 * A pick in words: "the face Extrude1, end", "the edge of Extrude1 between the side of line 2 and the end", "the edge
 * between Extrude1, end and Hole1, wall of the hole at point 7". A pick with no name: "an edge of Body1".
 */
export function pickWords(doc, ref, bodyName = null) {
  if (!ref) return 'a pick';
  if (ref.kind === 'face') {
    if (typeof ref.nm === 'string') return `the face ${nameWords(doc, ref.nm)}`;
    return bodyName ? `a face of ${bodyName}` : 'a face';
  }
  if (ref.kind === 'edge' && Array.isArray(ref.nm) && ref.nm.length === 2) {
    const [a, b] = ref.nm;
    const fa = stepOf(doc, a), fb = stepOf(doc, b);
    if (a === b) return `the seam of ${nameWords(doc, a)}`;
    if (fa && fa === fb) return `the edge of ${fa.name || fa.id} between the ${nameWords(doc, a, { own: true })} and the ${nameWords(doc, b, { own: true })}`;
    return `the edge between ${nameWords(doc, a)} and ${nameWords(doc, b)}`;
  }
  return bodyName ? `an edge of ${bodyName}` : 'an edge';
}

/** Hover words in an Edit dialog: "Face made by Extrude1, end", "Edge between Extrude1, end and ...". */
export function hoverWords(doc, kind, nm) {
  if (kind === 'face' && typeof nm === 'string' && nm !== '?') return `Face made by ${nameWords(doc, nm)}`;
  if (kind === 'edge' && Array.isArray(nm) && nm.length === 2) {
    const [a, b] = nm;
    const fa = stepOf(doc, a), fb = stepOf(doc, b);
    if (a === b) return `Seam of ${nameWords(doc, a)}`;
    if (fa && fa === fb) return `Edge of ${fa.name || fa.id} between the ${nameWords(doc, a, { own: true })} and the ${nameWords(doc, b, { own: true })}`;
    return `Edge between ${nameWords(doc, a)} and ${nameWords(doc, b)}`;
  }
  return null;
}

/**
 * Why a named pick is gone, when the design says so: the step that made it was deleted, is suppressed, comes after this
 * step now, failed; the sketch curve or point it was made from was deleted. null when nothing says.
 */
export function whyGone(doc, name, { at = -1, statusOf = null } = {}) {
  const names = Array.isArray(name) ? name : [name];
  for (const n of names) {
    if (typeof n !== 'string' || n === '?') continue;
    const f = stepOf(doc, n);
    if (!f) {
      // the id before the first '.' names no step of the design: that step was deleted
      if (/^[A-Za-z][\w]*_[a-z0-9]+\./.test(n)) return 'the step that made it was deleted';
      continue;
    }
    const k = doc.features.indexOf(f);
    const label = f.name || f.id;
    if (f.suppressed) return `${label} is suppressed`;
    if (at >= 0 && k >= at) return `${label} comes after it in the timeline now`;
    if (at >= 0 && k >= (doc.marker ?? Infinity)) return `${label} is rolled back`;
    const st = statusOf?.(f.id);
    if (st === 'error') return `${label} failed`;
    const role = n.slice(f.id.length + 1);
    let m;
    const sketchOf = (ff) => { const sid = ff.profiles?.[0]?.sketch; return sid ? doc.features.find((x) => x.id === sid) : null; };
    if ((m = /^s\.([lacs]\d+)$/.exec(role))) {
      const sk = sketchOf(f);
      if (sk?.sk?.ents && !sk.sk.ents[m[1]]) return `${curveWords(m[1])} was deleted from ${sk.name || 'its sketch'}`;
    }
    if ((m = /^h\.\((.+):(p\d+)\)\./.exec(role))) {
      const sk = doc.features.find((x) => x.id === m[1]);
      if (sk?.sk?.ents && !sk.sk.ents[m[2]]) return `its point was deleted from ${sk.name || 'its sketch'}`;
      if (!(f.points || []).some((p) => p.sketch === m[1] && (p.all || p.id === m[2]))) return `that hole was taken out of ${label}`;
    }
  }
  return null;
}

const plural = (n, one, many) => (n === 1 ? one : many);
const kindWord = (kind, n) => (kind === 'face' ? plural(n, 'face', 'faces') : plural(n, 'edge', 'edges'));

/** What the one pick a step cannot do without is, in its words ("the face it opens"). */
function essentialWhat(f, lost) {
  const nm = JSON.stringify(lost.nm ?? null);
  const same = (r) => r && JSON.stringify(r.nm ?? null) === nm;
  switch (f.type) {
    case 'sketch': return 'the face it is on';
    case 'shell': return 'the face it opens';
    case 'presspull': return 'its face';
    case 'smBend': return 'the face it bends';
    case 'smUnfold': return 'the face that stays put';
    case 'smConvert': return 'the face it starts from';
    case 'smCorner': return 'an edge of its flanges';
    case 'extrude':
      if (same(f.to1) || same(f.to2)) return 'the face it extrudes to';
      return lost.kind === 'face' ? 'the face it extrudes' : 'an edge it uses';
    case 'move': return (f.faces || []).some(same) ? 'a face it moves' : 'an edge it moves along';
    case 'cplane': return 'the face it is made from';
    case 'caxis': return lost.kind === 'face' ? 'the face it runs along' : 'the edge it runs along';
    default: return lost.kind === 'face' ? 'a face it uses' : 'an edge it uses';
  }
}

/**
 * The step's message when picks are gone or tied (null when none): the kernel's result `r` ({ status, lost, ties,
 * picks, message }) in words. at: the step's place in the timeline; statusOf(id): another step's status; bodyName(id).
 */
export function pickMessage(doc, f, r, { at = -1, statusOf = null, bodyName = null } = {}) {
  const lost = r?.lost || [], ties = r?.ties || [];
  if (!lost.length && !ties.length) return null;
  const label = f?.name || 'This step';
  const words = (x) => {
    const w = pickWords(doc, x, x.body && bodyName ? bodyName(x.body) : null);
    // why the design says it is gone (its step suppressed, deleted, failed...), else that its whole body is gone
    const why = whyGone(doc, x.nm, { at, statusOf }) || (x.bodyGone ? 'its body is gone' : null);
    return why ? `${w} (${why})` : w;
  };
  const parts = [];
  if (lost.length) {
    const p = r.picks;
    const list = lost.map(words).join('; ');
    if (p && p.of > 0 && r.status !== 'error') {
      const n = lost.length, done = Math.max(0, p.of - n);
      parts.push(`${n} of ${p.of} ${kindWord(p.kind, p.of)} ${plural(n, 'is', 'are')} gone: ${list}. ${done} ${kindWord(p.kind, done)} ${plural(done, 'was', 'were')} ${p.verb}.`);
    } else if (p && p.of > 0) {
      parts.push(`${p.of === 1 ? `its ${kindWord(p.kind, 1)} is gone` : `all ${p.of} ${kindWord(p.kind, p.of)} are gone`}: ${list}. Nothing was ${p.verb}.`);
    } else {
      // the one pick it cannot do without: the face's own words after "is gone" ("Shell1: the face it opens is gone: Extrude1, end.")
      const bare = lost.map((x) => (x.kind === 'face' && typeof x.nm === 'string' ? words(x).replace(/^the face /, '') : words(x))).join('; ');
      parts.push(`${essentialWhat(f || {}, lost[0])} is gone: ${bare}.`);
    }
  }
  if (ties.length) {
    // a named pick ties when its face was split (Q2); one with no name when two alike sit just as close (Q3)
    const listOf = (xs) => xs.map((x) => pickWords(doc, x, x.body && bodyName ? bodyName(x.body) : null)).join('; ');
    const check = 'Check it, or edit the step and pick the one you mean.';
    const split = ties.filter((x) => x.nm != null), alike = ties.filter((x) => x.nm == null);
    if (split.length) parts.push(`${listOf(split)} ${split.length === 1 ? 'was' : 'were'} split into pieces as near as each other to where ${split.length === 1 ? 'it was' : 'they were'} picked: it took one of them. ${check}`);
    if (alike.length) parts.push(`${listOf(alike)} ${alike.length === 1 ? 'fits' : 'each fit'} two ${kindWord(alike[0].kind, 2)} just as well: it took one of them. ${check}`);
  }
  // the kernel's own notes stay after (a repaired body, a flange shortened); the parts run on as sentences (a toast and
  // the timeline's tooltip keep no line breaks), each ending with its full stop
  const own = String(r.message || '').split('\n').map((x) => x.trim()).filter((x) => x && !/^A referenced (face|edge) was lost$|^A referenced body no longer exists$|^(The edge is gone|All \d+ edges are gone)$/.test(x));
  // the step's name is written once, at the start; a later part starts with a capital
  const named = parts.map((x, i) => (i === 0 ? `${label}: ${x}` : x.charAt(0).toUpperCase() + x.slice(1)));
  return [...named, ...own].map((x) => (/[.!?]$/.test(x) ? x : `${x}.`)).join(' ');
}
