// expr.js - unit-aware expression evaluator for JDCAD parameters and dimension fields.
//
// Understands parameter expressions plus sheet-metal-shop notation:
//   mixed numbers   1 1/2   1-1/2   -1 1/2   2 * 1 1/2
//   fractions       3/4 (plain division)   3/4" or 1/2 in (a fraction of that unit)
//   feet-inches     2'   2' 6"   2'-6"   2'6"   2'-6 1/2"   2' 6 1/2"   2'-6-1/2"
//   units           in inch inches "   ft foot feet '   mm cm m yd   deg ° rad
// Lengths evaluate to INCHES and angles to DEGREES (see ARCHITECTURE.md). Pure and dependency-free.
//
// Rules worth knowing:
//  - A unit may follow a number with or without a space. There is no implicit multiplication (2W is an error).
//  - A unit-suffixed number is one literal, so `2 in^2` means (2 in)^2.
//  - Tight `int-int/int` (no spaces) is a mixed number: `24-1/2` is 24.5 but `24 - 1/2` is 23.5.
//  - After a feet mark a `-` hugging the mark and followed by a number is a separator: `2'-6"`.
//    `2' - 6"` (spaces) is ordinary subtraction, and a bare number after a feet mark counts as inches.
//  - Units, pi/PI and function names are reserved; every other identifier is a parameter.
//  - Unit words are case-sensitive as bare operands (`in`) and case-insensitive right after a number (`24 IN`).

// unit -> [mul, div]: inches (lengths) or degrees (angles) = value * mul / div.
// Dividing (instead of multiplying by a reciprocal) keeps `25.4 mm` exactly 1 in.
const LEN = {
  in: [1, 1], inch: [1, 1], inches: [1, 1], '"': [1, 1],
  ft: [12, 1], foot: [12, 1], feet: [12, 1], "'": [12, 1],
  mm: [1, 25.4], cm: [1, 2.54], m: [1, 0.0254], yd: [36, 1],
};
const ANG = { deg: [1, 1], '°': [1, 1], rad: [180, Math.PI] };

const ratios = (t) => Object.freeze(Object.fromEntries(Object.entries(t).map(([k, [m, d]]) => [k, m / d])));
/** Unit spelling -> inches per unit. */
export const LENGTH_UNITS = ratios(LEN);
/** Unit spelling -> degrees per unit. */
export const ANGLE_UNITS = ratios(ANG);

// Every unit spelling -> { m, d, angle }. Symbol units (" ' degree-sign) are looked up by token kind.
const UNITS = new Map([
  ...Object.entries(LEN).map(([k, [m, d]]) => [k, { m, d, angle: false }]),
  ...Object.entries(ANG).map(([k, [m, d]]) => [k, { m, d, angle: true }]),
]);
const INCH_WORDS = new Set(['in', 'inch', 'inches']);

/** Thrown for every syntax, unit or evaluation problem; `.pos` is the 0-based character index when known. */
export class ExprError extends Error {
  constructor(message, pos) {
    super(message);
    this.name = 'ExprError';
    this.pos = pos;
  }
}

// ---------------------------------------------------------------------------------------------
// Tokenizer. Token = { k: kind, s: text, a: start, b: end, v?: number, int?: boolean }.
// kind is 'n' (number), 'id' (identifier), 'end', or the punctuation character itself.
// ---------------------------------------------------------------------------------------------

// Typographic characters people paste in from documents, mapped to their ASCII/standard meaning.
const CHAR_MAP = {
  '−': '-', '–': '-', '×': '*', '÷': '/',
  '′': "'", '’': "'", '″': '"', '”': '"', 'º': '°',
};
const PUNCT = new Set(['+', '-', '*', '/', '^', '(', ')', ',', '"', "'", '°']);
const TOKEN_RE = /\s+|(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|([^])/y;

/** Split source text into tokens; throws ExprError on a character that can't be part of an expression. */
function tokenize(src) {
  const toks = [];
  TOKEN_RE.lastIndex = 0;
  while (TOKEN_RE.lastIndex < src.length) {
    const a = TOKEN_RE.lastIndex;
    const m = TOKEN_RE.exec(src);
    const b = TOKEN_RE.lastIndex;
    if (m[1] !== undefined) {
      toks.push({ k: 'n', s: m[1], a, b, v: Number(m[1]), int: /^\d+$/.test(m[1]) });
    } else if (m[2] !== undefined) {
      toks.push({ k: 'id', s: m[2], a, b });
    } else if (m[3] !== undefined) {
      const k = CHAR_MAP[m[3]] ?? m[3];
      if (!PUNCT.has(k)) throw new ExprError(`Unexpected character "${m[3]}"`, a);
      toks.push({ k, s: m[3], a, b });
    }
  }
  toks.push({ k: 'end', s: '', a: src.length, b: src.length });
  return toks;
}

// ---------------------------------------------------------------------------------------------
// Parser (Pratt). AST nodes:
//   { t:'q', value, dim, angle, pos }        literal quantity (value already in inches / degrees)
//   { t:'param', name, pos }                  parameter reference
//   { t:'neg', a, pos }                       unary minus (unary plus returns its operand)
//   { t:'bin', op, a, b, pos }                + - * / ^
//   { t:'call', fn, args, pos }               function call, fn lower-cased
// ---------------------------------------------------------------------------------------------

const INF = Infinity;
/** Function name -> [minArgs, maxArgs]. */
const ARITY = {
  sqrt: [1, 1], abs: [1, 1], round: [1, 1], floor: [1, 1], ceil: [1, 1],
  sin: [1, 1], cos: [1, 1], tan: [1, 1], asin: [1, 1], acos: [1, 1], atan: [1, 1],
  atan2: [2, 2], pow: [2, 2], min: [1, INF], max: [1, INF], hypot: [1, INF],
};
const BP = new Map([['+', 10], ['-', 10], ['*', 20], ['/', 20], ['^', 40]]);
const UNARY_BP = 30; // tighter than * and /, looser than ^ so -2^2 is -4
const MAX_DEPTH = 200;

const unexpected = (t) =>
  new ExprError(t.k === 'end' ? 'Unexpected end of expression' : `Unexpected "${t.s}"`, t.a);
const tight = (x, y) => x.b === y.a; // no whitespace between the two tokens
const isInt = (x) => x.k === 'n' && x.int;
/** Unit named by a token that follows a number (symbol kinds, or a word matched case-insensitively). */
const unitOf = (x) => (x.k === 'id' ? UNITS.get(x.s) ?? UNITS.get(x.s.toLowerCase()) : UNITS.get(x.k));
const fraction = (n, d) => {
  if (d.v === 0) throw new ExprError('Division by zero', d.a);
  return n.v / d.v;
};
const arityText = (lo, hi) => {
  const s = (n) => `${n} argument${n === 1 ? '' : 's'}`;
  return lo === hi ? `exactly ${s(lo)}` : hi === INF ? `at least ${s(lo)}` : `${lo} to ${hi} arguments`;
};

/** Turn a token list into an AST. */
function parseTokens(toks) {
  const last = toks.length - 1;
  let i = 0;
  let depth = 0;
  const peek = (n = 0) => toks[Math.min(i + n, last)];
  const take = () => {
    const t = toks[i];
    if (i < last) i++;
    return t;
  };
  const lit = (value, dim, angle, pos) => ({ t: 'q', value, dim, angle, pos });

  function expr(rbp) {
    if (++depth > MAX_DEPTH) throw new ExprError('Expression is nested too deeply', peek().a);
    let left = nud();
    for (;;) {
      const t = peek();
      const bp = BP.get(t.k);
      if (bp === undefined || bp <= rbp) break;
      take();
      left = { t: 'bin', op: t.k, a: left, b: expr(t.k === '^' ? bp - 1 : bp), pos: t.a };
    }
    depth--;
    return left;
  }

  function nud() {
    const t = take();
    switch (t.k) {
      case 'n': return number(t);
      case 'id': return ident(t);
      case '-': return { t: 'neg', a: expr(UNARY_BP), pos: t.a };
      case '+': return expr(UNARY_BP);
      case '(': {
        const inner = expr(0);
        closeParen();
        return inner;
      }
      default: throw unexpected(t);
    }
  }

  function closeParen() {
    const c = take();
    if (c.k === ')') return;
    throw c.k === 'end' ? new ExprError('Missing ")"', c.a) : unexpected(c);
  }

  function ident(t) {
    const low = t.s.toLowerCase();
    if (peek().k === '(') {
      if (!Object.hasOwn(ARITY, low)) throw new ExprError(`Unknown function "${t.s}"`, t.a);
      return call(t, low);
    }
    if (t.s === 'pi' || t.s === 'PI') return lit(Math.PI, 0, false, t.a);
    const u = UNITS.get(t.s);
    if (u) return lit(u.m / u.d, u.angle ? 0 : 1, u.angle, t.a);
    return { t: 'param', name: t.s, pos: t.a };
  }

  function call(t, fn) {
    take(); // '('
    const args = [];
    if (peek().k === ')') {
      take();
    } else {
      for (;;) {
        args.push(expr(0));
        const c = take();
        if (c.k === ')') break;
        if (c.k !== ',') throw c.k === 'end' ? new ExprError('Missing ")"', c.a) : unexpected(c);
      }
    }
    const [lo, hi] = ARITY[fn];
    if (args.length < lo || args.length > hi) {
      throw new ExprError(`${fn}() takes ${arityText(lo, hi)}`, t.a);
    }
    return { t: 'call', fn, args, pos: t.a };
  }

  // Value of a number literal starting at token t, absorbing shop-notation fractions that follow it.
  // inchesCtx: we are reading the inches part after a feet mark, where a bare `3/4` is a fraction.
  function core(t, inchesCtx) {
    if (!t.int) return t.v;
    const a = peek(0), b = peek(1), c = peek(2);
    // mixed number with a space: `1 1/2`
    if (isInt(a) && b.k === '/' && tight(a, b) && isInt(c) && tight(b, c)) {
      take(); take(); take();
      return t.v + fraction(a, c);
    }
    // hyphenated mixed number, no spaces anywhere: `1-1/2`
    if (a.k === '-' && tight(t, a) && isInt(b) && tight(a, b) && c.k === '/' && tight(b, c)) {
      const d = peek(3);
      if (isInt(d) && tight(c, d)) {
        take(); take(); take(); take();
        return t.v + fraction(b, d);
      }
    }
    // plain `3/4`: a fraction only if a unit follows (3/4" = 0.75 in); otherwise ordinary division
    if (a.k === '/' && tight(t, a) && isInt(b) && tight(a, b) && (inchesCtx || unitOf(c))) {
      take(); take();
      return fraction(t, b);
    }
    return t.v;
  }

  function number(t) {
    const v = core(t, false);
    const u = peek();
    if (u.k === "'") {
      take();
      const f = UNITS.get("'");
      let inches = 0;
      let n = peek();
      if (n.k === '-' && tight(u, n) && peek(1).k === 'n') { // `2'-6"`: the hyphen is a separator
        take();
        n = peek();
      }
      if (n.k === 'n') {
        take();
        inches = core(n, true);
        const close = peek();
        if (close.k === '"' || (close.k === 'id' && INCH_WORDS.has(close.s.toLowerCase()))) take();
      }
      return lit((v * f.m) / f.d + inches, 1, false, t.a);
    }
    const un = unitOf(u);
    if (un) {
      take();
      return lit((v * un.m) / un.d, un.angle ? 0 : 1, un.angle, t.a);
    }
    if (u.k === 'id') throw new ExprError(`Unexpected "${u.s}": expected a unit or an operator`, u.a);
    return lit(v, 0, false, t.a);
  }

  if (last === 0) throw new ExprError('Empty expression', 0);
  const ast = expr(0);
  const rest = peek();
  if (rest.k !== 'end') throw unexpected(rest);
  return ast;
}

const CACHE = new Map();
/** Parse (with a small cache, since parameters re-evaluate the same text on every regen). */
function parse(src) {
  let ast = CACHE.get(src);
  if (ast === undefined) {
    ast = parseTokens(tokenize(src));
    if (CACHE.size >= 500) CACHE.clear();
    CACHE.set(src, ast);
  }
  return ast;
}

// ---------------------------------------------------------------------------------------------
// Evaluator. A quantity is { value, dim, angle }: dim is the length power (0 unitless, 1 length,
// 2 area ...), angle marks degrees. Literal AST nodes already have that shape and are returned as-is.
// ---------------------------------------------------------------------------------------------

const Q = (value, dim = 0, angle = false) => ({ value, dim, angle });
const mismatch = (msg, pos) => new ExprError(`Units don't match: ${msg}`, pos);
const DIM_NAMES = ['a unitless number', 'a length', 'an area', 'a volume'];
const describe = (x) => (x.angle ? 'an angle' : DIM_NAMES[x.dim] ?? `a quantity of length^${x.dim}`);

/** Result kind of a + b (and of min/max/hypot/atan2 arguments), promoting unitless to inches / degrees. */
function unify(a, b, verb, pos) {
  if (a.angle || b.angle) {
    if ((a.angle || a.dim === 0) && (b.angle || b.dim === 0)) return { dim: 0, angle: true };
  } else if (a.dim === b.dim) {
    return { dim: a.dim, angle: false };
  } else if ((a.dim === 0 && b.dim === 1) || (a.dim === 1 && b.dim === 0)) {
    return { dim: 1, angle: false };
  }
  throw mismatch(`cannot ${verb} ${describe(a)} and ${describe(b)}`, pos);
}

function mul(a, b, pos) {
  if (a.angle || b.angle) {
    const other = a.angle ? b : a;
    if (a.angle && b.angle) throw mismatch('cannot multiply two angles', pos);
    if (other.dim !== 0) throw mismatch(`cannot multiply an angle by ${describe(other)}`, pos);
    return Q(a.value * b.value, 0, true);
  }
  return Q(a.value * b.value, a.dim + b.dim);
}

function div(a, b, pos) {
  if (b.value === 0) throw new ExprError('Division by zero', pos);
  if (a.angle && b.angle) return Q(a.value / b.value); // angle / angle is a plain ratio
  if (a.angle && b.dim === 0 && !b.angle) return Q(a.value / b.value, 0, true);
  if (a.angle || b.angle) throw mismatch(`cannot divide ${describe(a)} by ${describe(b)}`, pos);
  return Q(a.value / b.value, a.dim - b.dim);
}

function power(a, b, pos) {
  if (b.angle || b.dim !== 0) throw mismatch('an exponent must be a unitless number', pos);
  if (a.angle) {
    if (b.value === 1) return a;
    throw mismatch('cannot raise an angle to a power', pos);
  }
  const d = a.dim * b.value;
  if (Math.abs(d - Math.round(d)) > 1e-9) {
    throw mismatch(`cannot raise ${describe(a)} to the power ${b.value}`, pos);
  }
  const v = Math.pow(a.value, b.value);
  if (!Number.isFinite(v)) throw new ExprError('Result is not a valid number', pos);
  return Q(v, Math.round(d) || 0);
}

// --- trig in degrees, exact at the angles shops actually use (multiples of 30 and 45) ---
const D2R = Math.PI / 180;
const S3 = Math.sqrt(3) / 2;
const SIN30 = [0, 0.5, S3, 1, S3, 0.5, 0, -0.5, -S3, -1, -S3, -0.5]; // sin(0), sin(30) ... sin(330)

function sinDeg(d) {
  const r = ((d % 360) + 360) % 360;
  if (r % 30 === 0) return SIN30[r / 30];
  if (r % 45 === 0) return r < 180 ? Math.SQRT1_2 : -Math.SQRT1_2;
  return Math.sin(r * D2R);
}
const cosDeg = (d) => sinDeg(d + 90);
/** Inverse-trig result in degrees with floating-point dust removed (asin(0.5) -> 30, not 30.000000000000004). */
function cleanDeg(rad) {
  const r = rad / D2R;
  const s = Math.round(r * 1e9) / 1e9;
  return Math.abs(r - s) < 1e-11 ? s : r;
}
const roundHalfAway = (v) => Math.sign(v) * Math.round(Math.abs(v));

/** Degrees from an angle, or from a unitless number (taken as degrees); anything else is an error. */
function degreesOf(x, fn, pos) {
  if (x.angle || x.dim === 0) return x.value;
  throw mismatch(`${fn}() needs an angle, not ${describe(x)}`, pos);
}
/** A plain number for inverse trig. */
function plainOf(x, fn, pos) {
  if (!x.angle && x.dim === 0) return x.value;
  throw mismatch(`${fn}() needs a unitless number, not ${describe(x)}`, pos);
}
/** Fold args pairwise through unify so lengths/angles keep their kind (min, max, hypot). */
function fold(args, pos, step) {
  let acc = args[0];
  for (let i = 1; i < args.length; i++) {
    const k = unify(acc, args[i], 'combine', pos);
    acc = Q(step(acc.value, args[i].value), k.dim, k.angle);
  }
  return acc;
}

const FUNCS = {
  sqrt([x], pos) {
    if (x.angle || x.dim % 2 !== 0) throw mismatch(`cannot take the square root of ${describe(x)}`, pos);
    if (x.value < 0) throw new ExprError('Square root of a negative number', pos);
    return Q(Math.sqrt(x.value), x.dim / 2);
  },
  abs: ([x]) => Q(Math.abs(x.value), x.dim, x.angle),
  round: ([x]) => Q(roundHalfAway(x.value), x.dim, x.angle),
  floor: ([x]) => Q(Math.floor(x.value), x.dim, x.angle),
  ceil: ([x]) => Q(Math.ceil(x.value), x.dim, x.angle),
  min: (args, pos) => fold(args, pos, Math.min),
  max: (args, pos) => fold(args, pos, Math.max),
  hypot(args, pos) {
    const r = fold(args, pos, Math.hypot);
    return Q(Math.abs(r.value), r.dim, r.angle);
  },
  pow: ([a, b], pos) => power(a, b, pos),
  sin: ([x], pos) => Q(sinDeg(degreesOf(x, 'sin', pos))),
  cos: ([x], pos) => Q(cosDeg(degreesOf(x, 'cos', pos))),
  tan([x], pos) {
    const d = degreesOf(x, 'tan', pos);
    const c = cosDeg(d);
    if (c === 0) throw new ExprError('tan is undefined at 90 degrees', pos);
    return Q(sinDeg(d) / c);
  },
  asin([x], pos) {
    const v = plainOf(x, 'asin', pos);
    if (v < -1 || v > 1) throw new ExprError('asin needs a value between -1 and 1', pos);
    return Q(cleanDeg(Math.asin(v)), 0, true);
  },
  acos([x], pos) {
    const v = plainOf(x, 'acos', pos);
    if (v < -1 || v > 1) throw new ExprError('acos needs a value between -1 and 1', pos);
    return Q(cleanDeg(Math.acos(v)), 0, true);
  },
  atan: ([x], pos) => Q(cleanDeg(Math.atan(plainOf(x, 'atan', pos))), 0, true),
  atan2([y, x], pos) {
    if (unify(y, x, 'combine', pos).angle) throw mismatch('atan2() needs lengths or plain numbers', pos);
    return Q(cleanDeg(Math.atan2(y.value, x.value)), 0, true);
  },
};

function lookup(n, params) {
  const r = params ? params(n.name) : undefined;
  if (r === undefined || r === null) throw new ExprError(`Unknown parameter "${n.name}"`, n.pos);
  if (typeof r.value !== 'number' || Number.isNaN(r.value)) {
    throw new ExprError(`Parameter "${n.name}" has no numeric value`, n.pos);
  }
  return Q(r.value, r.dim || 0, !!r.angle);
}

function ev(n, params) {
  switch (n.t) {
    case 'q': return n;
    case 'param': return lookup(n, params);
    case 'neg': {
      const a = ev(n.a, params);
      return Q(-a.value, a.dim, a.angle);
    }
    case 'bin': {
      const a = ev(n.a, params);
      const b = ev(n.b, params);
      switch (n.op) {
        case '+': {
          const k = unify(a, b, 'add', n.pos);
          return Q(a.value + b.value, k.dim, k.angle);
        }
        case '-': {
          const k = unify(a, b, 'subtract', n.pos);
          return Q(a.value - b.value, k.dim, k.angle);
        }
        case '*': return mul(a, b, n.pos);
        case '/': return div(a, b, n.pos);
        default: return power(a, b, n.pos);
      }
    }
    default: { // 'call'
      const r = FUNCS[n.fn](n.args.map((x) => ev(x, params)), n.pos);
      if (!Number.isFinite(r.value)) throw new ExprError(`${n.fn}() gave an invalid result`, n.pos);
      return r;
    }
  }
}

/** Apply the caller's expected kind: unitless -> inches/degrees, wrong kind -> ExprError. */
function coerce(r, expect) {
  let { dim, angle } = r;
  switch (expect) {
    case 'any': break;
    case 'length':
      if (angle || (dim !== 0 && dim !== 1)) throw mismatch('expected a length');
      dim = 1;
      break;
    case 'angle':
      if (!angle && dim !== 0) throw mismatch('expected an angle');
      dim = 0;
      angle = true;
      break;
    case 'scalar':
      if (angle || dim !== 0) throw mismatch('expected a unitless number');
      break;
    default: throw new RangeError(`Unknown expect "${expect}"`);
  }
  if (!Number.isFinite(r.value)) throw new ExprError('Result is not a valid number');
  return { value: r.value === 0 ? 0 : r.value, dim, angle };
}

// ---------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------

/**
 * Evaluate an expression. Lengths come back in inches and angles in degrees.
 * opts.params(name) -> {value, dim, angle} | undefined supplies parameters;
 * opts.expect ('length'|'angle'|'scalar'|'any') coerces/validates the result kind.
 */
export function evaluate(src, opts) {
  const ast = parse(typeof src === 'string' ? src : String(src ?? ''));
  return coerce(ev(ast, opts?.params), opts?.expect ?? 'any');
}

/** Unique parameter names used by an expression, in order of first use. Blank text -> []. */
export function references(src) {
  const text = typeof src === 'string' ? src : String(src ?? '');
  if (text.trim() === '') return [];
  const out = new Set();
  const walk = (n) => {
    if (n.t === 'param') out.add(n.name);
    else if (n.t === 'neg') walk(n.a);
    else if (n.t === 'bin') { walk(n.a); walk(n.b); }
    else if (n.t === 'call') n.args.forEach(walk);
  };
  walk(parse(text));
  return [...out];
}

/** True if `name` can be a parameter name: identifier syntax and not a unit, constant or function name. */
export function isValidParamName(name) {
  return typeof name === 'string'
    && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
    && name !== '__proto__' // the one name a plain object cannot keep as its own: storing it would change the object
    && name !== 'pi' && name !== 'PI'
    && !UNITS.has(name)
    && !Object.hasOwn(ARITY, name.toLowerCase());
}

/** Rename a parameter inside expression text; only identifier tokens change, all other text is kept verbatim. */
export function substituteParam(src, oldName, newName) {
  let toks;
  try {
    toks = tokenize(src);
  } catch {
    // Text with a bad character can't be tokenized; fall back to a word-boundary rename so renames never throw.
    const esc = String(oldName).replace(/[^A-Za-z0-9_]/g, '\\$&');
    return src.replace(new RegExp(`(?<![A-Za-z0-9_.])${esc}(?![A-Za-z0-9_(])`, 'g'), () => newName);
  }
  let out = '';
  let from = 0;
  toks.forEach((t, i) => {
    if (t.k !== 'id' || t.s !== oldName) return;
    if (i > 0 && toks[i - 1].k === 'n') return; // unit right after a number (24in)
    if (toks[i + 1].k === '(') return; // function call
    if (t.s === 'pi' || t.s === 'PI' || UNITS.has(t.s)) return; // constant / bare unit
    out += src.slice(from, t.a) + newName;
    from = t.b;
  });
  return out + src.slice(from);
}
