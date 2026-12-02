// A stand-in for electron/jdtakeoff-preload.cjs in the browser e2e flow (e2e/flow36.mjs): the same window.jdtakeoffHost
// calls, with files fetched from /__fixture/<name> (the test serves them), settings, reviews and the glyph library kept
// in memory (window.__mock), and every send recorded. Switches on window.__mock: aiDown (LM Studio not running),
// aiAnswer (what the AI says), fonts (installed fonts by name: [{ path, names }]), fontFile (the fixture read for any).
(() => {
  const mem = { prefs: {}, reviews: {}, glyphs: {}, calls: [], recent: [], fonts: [], fontFile: '' };
  window.__mock = mem;
  const fetchBytes = async (name) => {
    const r = await fetch(`/__fixture/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`ENOENT: no such file, open '${name}'`);
    return new Uint8Array(await r.arrayBuffer());
  };
  const base = (p) => String(p).split(/[\\/]/).pop();
  // (0.61.0) a DWG as electron/jdtakeoff.cjs hands it over with no ODA File Converter: its own bytes, read by the page's own
  // DWG reader; via 'libredwg' (the page asks when its reader could not read it): window.__mock.libreDxf's bytes, or a refusal
  const readSet = async (p, o) => {
    if (!/\.(pdf|dxf|dwg|ifc|rvt)$/i.test(p)) throw new Error(`${base(p)} is not a drawing set (PDF, DXF, DWG) or a building model (IFC, Revit)`);
    if (/\.dwg$/i.test(p) && o?.via === 'libredwg') {
      mem.calls.push(['libredwg', p]);
      if (!mem.libreDxf) throw new Error(`${base(p)} could not be converted: LibreDWG wrote no DXF`);
      const d = await fetchBytes(mem.libreDxf);
      return { path: p, name: base(p), size: d.length, mtime: 1760000000000, bytes: d, converted: { from: 'dwg', by: 'libredwg', warnings: [] } };
    }
    const b = await fetchBytes(base(p));
    return { path: p, name: base(p), size: b.length, mtime: 1760000000000, bytes: b, ...(/\.dwg$/i.test(p) ? { converted: { from: 'dwg', by: 'builtin', warnings: [] } } : {}) };
  };
  const copy = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  window.jdtakeoffHost = {
    openSet: async () => { mem.calls.push(['openSet']); return mem.cancelOpen ? null : readSet(mem.nextSet || 'C:\\Jobs\\Sample Set.pdf'); },
    readSet: async (p, o) => { mem.calls.push(['readSet', p]); return readSet(p, o); },
    // (#89) DWG drawings: LibreDWG installed with the app, no ODA File Converter; getting it starts its installer
    dwgConverters: async () => ({ oda: mem.oda || null, libre: 'C:\\Program Files\\AlmostCAD\\resources\\dwg\\dwg2dxf.exe' }),
    dwgGetOda: async () => { mem.calls.push(['dwgGetOda']); return mem.odaFails ? { page: true, why: 'the download was not the installer' } : { started: true, file: 'C:\\Temp\\ODAFileConverter.msi' }; },
    exportFile: async (a) => { mem.calls.push(['exportFile', a.defaultName]); mem.lastExport = a; return `C:\\Jobs\\${a.defaultName}`; },
    writeFile: async (a) => ({ path: a.path, size: String(a.data).length }),
    getRecent: async () => copy(mem.recent),
    addRecent: async (p, x) => { mem.calls.push(['addRecent', p, x?.sheets]); return []; },
    clearRecent: async () => [],
    getPrefs: async () => copy(mem.prefs),
    setPrefs: async (o) => { mem.prefs = copy(o); return copy(mem.prefs); },
    reviewKey: async (p, s, m) => `${String(p.length).padStart(4, '0')}${String(s).padStart(8, '0').slice(-8)}00000000`.slice(0, 20),
    getReview: async (k) => copy(mem.reviews[k] || null),
    setReview: async (k, d) => { mem.reviews[k] = copy(d); return true; },
    getGlyphs: async () => copy(mem.glyphs),
    addGlyphs: async (e) => { mem.calls.push(['addGlyphs', Object.keys(e).length]); Object.assign(mem.glyphs, e); return copy(mem.glyphs); },
    removeGlyphs: async (keys) => { mem.calls.push(['removeGlyphs', keys.length]); for (const k of keys) delete mem.glyphs[k]; return copy(mem.glyphs); },
    listFonts: async () => mem.fonts.map((f) => ({ path: f.path, name: base(f.path), size: 1 })),
    fontNames: async () => copy(mem.fonts),
    readFont: async (p) => { mem.calls.push(['readFont', p]); if (!mem.fontFile) throw new Error('no font'); return fetchBytes(mem.fontFile); },
    takeoffStd: async () => ({}),
    aiModels: async () => {
      if (mem.aiDown) throw new Error(`nothing answers on port ${mem.prefs.aiPort || 1234} on this PC`);
      return { port: mem.prefs.aiPort || 1234, host: mem.prefs.aiHost || '127.0.0.1', model: mem.aiModel || '', models: [{ id: 'text-embedding-nomic' }, { id: 'qwen/qwen3-vl-8b' }] };
    },
    aiConfig: async () => ({ brain: { host: '', port: 1234, model: '', cpuExperts: 0.6 }, worker: { host: mem.prefs.aiHost || '', port: mem.prefs.aiPort || 1234, model: '' }, eval: mem.aiEval || null }),
    aiSetServer: async (o) => { mem.calls.push(['aiSetServer', o.host, o.port]); return true; },
    aiSetEval: async (ev) => { mem.calls.push(['aiSetEval', ev.right, ev.total]); mem.aiEval = ev; return { eval: ev }; },
    aiCancel: async (id) => { mem.calls.push(['aiCancel', id]); (mem.cancelled ||= {})[id] = true; return true; },
    pathForFile: () => null,
    aiAsk: async (o) => {
      mem.calls.push(['aiAsk', o.model]);
      mem.lastAsk = o;
      (mem.asks ||= []).push(o);
      // 0.100: a streamed answer. mem.aiStream = { pieces: [the answer's JSON text in pieces], gap: ms between them, then: 'wait' (the model
      // goes on writing until Stop) | 'idle' (it goes quiet: the main process ends it) | omitted (it finishes) }; with no onChunk, or
      // no mem.aiStream, the whole answer at the end as before
      if (typeof o.onChunk === 'function' && mem.aiStream) {
        let text = '';
        for (const piece of mem.aiStream.pieces) {
          await new Promise((r) => setTimeout(r, mem.aiStream.gap || 30));
          if (mem.cancelled?.[o.id]) return { answer: null, raw: text, model: o.model, ended: 'stopped', streamed: true };
          text += piece;
          o.onChunk({ text, thinking: false });
        }
        if (mem.aiStream.then === 'wait') { while (!mem.cancelled?.[o.id]) await new Promise((r) => setTimeout(r, 30)); return { answer: null, raw: text, model: o.model, ended: 'stopped', streamed: true }; }
        if (mem.aiStream.then === 'idle') return { answer: null, raw: text, model: o.model, ended: 'idle', idleSec: 1, streamed: true };
        let answer = null;
        try { answer = JSON.parse(text); } catch { /* cut */ }
        return { answer, raw: text, model: o.model, ended: 'done', streamed: true };
      }
      if (mem.aiSlow) await new Promise((r) => setTimeout(r, mem.aiSlow));
      return { answer: copy(mem.aiAnswer) || { values: {}, sure: false, note: 'cannot read it' }, raw: '{}', model: o.model };
    },
    sendTakeoff: async (a) => { mem.calls.push(['sendTakeoff', a.name]); mem.lastTakeoff = copy(a); return { ok: true, file: `C:\\Jobs\\${a.name}.takeoff.json`, items: 13 }; },
    sendJductcam: async (a) => {
      mem.calls.push(['sendJductcam', a.name]);
      mem.lastJob = copy(a);
      if (mem.jductcamDown) return { ok: false, error: 'AlmostCAM was not found on this PC', file: `C:\\Jobs\\${a.name}.jductcam.json` };
      return { ok: true, name: a.name, items_total: a.doc.items.length, items_ok: a.doc.items.length, item_errors: 0, items_asked: 0, opened: true };
    },
    // your own export layouts (0.35.0): the template library in memory (mem.templates: file -> template)
    templatesList: async (kind) => ({ folder: 'C:\\Users\\me\\Documents\\AlmostCAD\\Templates', items: Object.entries(mem.templates || {}).filter(([, t]) => t.kind === kind).map(([file, t]) => ({ file, name: t.name, description: t.description || '', modified: t.modified, preview: '' })), problems: [] }),
    templatesRead: async (kind, file) => { const t = (mem.templates || {})[file]; if (!t || t.kind !== kind) throw new Error('gone'); return copy(t); },
    templatesSave: async (t, o = {}) => {
      mem.templates ||= {};
      const want = `${t.name}.actemplate`;
      if (mem.templates[want] && !o.overwrite && o.file !== want) return { exists: true, file: want };
      mem.templates[want] = copy(t);
      if (o.file && o.file !== want) delete mem.templates[o.file];
      mem.calls.push(['templatesSave', want]);
      return { file: want };
    },
    templatesDelete: async (kind, file) => { delete (mem.templates || {})[file]; return { trashed: true }; },
    templatesImport: async () => ({ files: [], errors: [] }),
    templatesExport: async () => null,
    templatesFolder: async () => ({ opened: true }),
    appInfo: async () => ({ version: 'test' }),
    showItemInFolder: async () => true,
    setTitle: async (t) => { mem.title = t; return true; },
    onOpenFile: (cb) => { mem.openCb = cb; return () => {}; },
    rendererReady: () => { mem.ready = true; },
  };
})();
