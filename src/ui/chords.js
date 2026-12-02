// Chord keys: the two-letter keys (WA, DR, DE ...) and the three-letter ones (F2E), typed within a moment of
// each other, run a command. One matcher for every workspace that has them (0.106.0: lifted out of the DRAWING sheet,
// src/drawings/ductsheet.js, so BUILDING shares it); each workspace hands it its own table and its own hooks.
//
//   const keys = new ChordKeys({ table: { WA: { label: 'Wall', run: (host) => ... } }, host, ... });
//   onKeyDown(e) { if (keys.key(e)) return true; ... }
//
// Nothing here touches the page: the hooks do (so the matcher is tested in Node).

/** How long the letters of one chord may be apart, how long a held first letter waits, how long a key that also starts a longer one waits. */
export const SEQ_MS = 1200, HOLD_MS = 450, AMB_MS = 650;

/** Every table entry's key words: upper case, letters and digits, two or three of them. */
export const chordCodes = (table) => Object.keys(table || {});

/**
 * What is wrong with one table: a code that is not two to four capital letters or digits (`form`), or that is the same
 * code as another written differently (`case`: "wa" and "WA"). A code that starts another (DO and DOR) is no clash: the
 * matcher runs the short one after AMB_MS unless the longer one's next letter comes. `chordWaits` lists those.
 */
export function chordClashes(table) {
  const codes = chordCodes(table), out = [], seen = new Map();
  for (const a of codes) {
    if (!/^[A-Z0-9]{2,4}$/.test(a)) out.push({ kind: 'form', a });
    const up = a.toUpperCase();
    if (seen.has(up)) out.push({ kind: 'case', a: seen.get(up), b: a });
    else seen.set(up, a);
  }
  return out;
}

/** The chords that wait for a longer one: `{ a: 'DO', b: 'DOR' }` (the key DO runs after AMB_MS, DOR at its third letter). */
export function chordWaits(table) {
  const codes = chordCodes(table), out = [];
  for (const a of codes) for (const b of codes) if (a !== b && b.startsWith(a)) out.push({ a, b });
  return out;
}

/** Tables written as one list of [name, table] pairs (workspaces that share one keyboard): a code two of them both write. */
export function chordTwins(tables) {
  const seen = new Map(), out = [];
  for (const [name, table] of tables) for (const code of chordCodes(table)) {
    if (seen.has(code)) out.push({ kind: 'twin', code, a: seen.get(code), b: name });
    else seen.set(code, name);
  }
  return out;
}

export class ChordKeys {
  /**
   * @param {object} o
   * @param {object} o.table     code -> { label: string | (host) => string, run: (host) => void }
   * @param {object} o.host      what `run` and `label` are handed (the workspace)
   * @param {(msg:string)=>void} [o.say]       the hint line: "DE: Delete" before the key runs
   * @param {(ch:string)=>string|null} [o.ownCommand]   the id of the command the first letter's own key starts (put away again when a second letter comes)
   * @param {(id:string)=>boolean} [o.isActive]         whether that command is the one running now
   * @param {(id:string)=>void} [o.cancel]              puts it away
   * @param {Set<string>} [o.hold]   first letters (lower case) whose own key waits for a second letter (S: the toolbox)
   * @param {()=>any} [o.pointerAt]  where the pointer is (handed back to onHold)
   * @param {(at:any)=>void} [o.onHold]      a held letter's time ran out with no second letter
   * @param {(prev:object, k:string)=>boolean} [o.onHoldMiss]  a held letter and a second one that makes no key
   * @param {()=>number} [o.now]
   */
  constructor(o) {
    this.table = o.table; this.host = o.host;
    this.say = o.say || (() => {});
    this.ownCommand = o.ownCommand || (() => null);
    this.isActive = o.isActive || (() => false);
    this.cancel = o.cancel || (() => {});
    this.hold = o.hold || new Set();
    this.pointerAt = o.pointerAt || (() => null);
    this.onHold = o.onHold || (() => {});
    this.onHoldMiss = o.onHoldMiss || (() => false);
    this.now = o.now || (() => performance.now());
    this.seq = null; this._amb = null; this._hold = null; this._holdPending = false;
  }

  /** Forget a half-typed chord (the workspace is left). */
  reset() { clearTimeout(this._hold); clearTimeout(this._amb); this._holdPending = false; this.seq = null; }

  /** A key down event: true when the matcher took it. */
  key(e) {
    const T = this.table, k = e.key;
    if (e.ctrlKey || e.altKey || e.metaKey || k.length !== 1 || !/[a-z0-9]/i.test(k)) { this.seq = null; return false; }
    const ch = k.toUpperCase(), now = this.now();
    const prev = this.seq && now - this.seq.t < SEQ_MS ? this.seq : null;
    const codes = chordCodes(T);
    let code = prev ? prev.s + ch : '';
    const longer = (cd) => codes.some((c) => c.length > cd.length && c.startsWith(cd));
    // a key waiting for a longer one (PO for POL) that this letter does not make: it runs now, the letter starts anew
    if (prev?.ready && !T[code] && !longer(code)) {
      clearTimeout(this._amb);
      this.seq = null;
      this._run(prev.ready, prev);
      return this.key(e);
    }
    if (prev && T[code]) {
      // a key that also starts a longer one: run in a moment unless the longer one's next letter comes
      if (longer(code)) {
        clearTimeout(this._amb);
        this.seq = { ...prev, s: code, t: now, ready: code };
        this._amb = setTimeout(() => { if (this.seq?.ready === code) { const p0 = this.seq; this.seq = null; this._run(code, p0); } }, AMB_MS);
        return true;
      }
      clearTimeout(this._amb);
      this.seq = null;
      this._run(code, prev);
      return true;
    }
    // (a key of three: F2E) part of the way there - the key is kept for the next
    if (prev && codes.some((c) => c.length > code.length && c.startsWith(code))) {
      this.seq = { ...prev, s: code, t: now };
      return true;
    }
    // a held letter and a second one that makes no key: the workspace's own answer (the toolbox, the letter typed in its search)
    if (prev && this.hold.has(prev.s.toLowerCase()) && this._holdPending) {
      clearTimeout(this._hold);
      this._holdPending = false;
      this.seq = null;
      this.onHoldMiss(prev, k);
      return true;
    }
    if (!codes.some((c) => c[0] === ch)) { this.seq = null; return false; }
    // the command its own key runs, to put away if a second letter comes
    const low = ch.toLowerCase();
    this.seq = { s: ch, t: now, cmd: this.ownCommand(low) || null };
    if (this.hold.has(low)) {
      clearTimeout(this._hold);
      const at = this.pointerAt();
      this.seq.at = at;
      this._holdPending = true;
      this._hold = setTimeout(() => {
        this._holdPending = false;
        if (this.seq?.s !== ch) return;
        this.seq = null;
        this.onHold(at);
      }, HOLD_MS);
      return true;
    }
    return false;
  }

  /** Run chord `code` (typed after `prev`'s first letters): the first letter's own tool is put away first. */
  _run(code, prev) {
    clearTimeout(this._hold);
    this._holdPending = false;
    if (prev?.cmd && this.isActive(prev.cmd)) this.cancel(prev.cmd);
    const lab = this.table[code].label;
    this.say(`${code}: ${typeof lab === 'function' ? lab(this.host) : lab}`);
    this.table[code].run(this.host);
  }
}
