// Render to file, the Render Gallery, depth of field and Publish Video's MP4 (0.113.0): a job's plan checked in words,
// the progress words, the gallery kept with the design but outside the undo snapshots, the scene's depth of field, the
// MP4 writer read back box by box, and the video plan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planJob, jobText, jobFraction, cleanRenders, nextRenderName, toBase64, fromBase64 } from '../src/render/renderJobs.js';
import * as S from '../src/render/sceneSettings.js';
import { muxMP4, readBoxes, codecOf } from '../src/core/mp4.js';
import { videoPlan } from '../src/anim/video.js';
import { Doc } from '../src/doc/document.js';

test('a render job\'s plan: sizes up to 4K, a quality or samples, or a time limit; refusals say what to fix', () => {
  assert.deepEqual(planJob({}), { w: 1920, h: 1080, samples: 256, seconds: 0, format: 'png', denoise: true });
  assert.deepEqual(planJob({ size: '4k', quality: 'final', format: 'jpg', denoise: false }), { w: 3840, h: 2160, samples: 1024, seconds: 0, format: 'jpg', denoise: false });
  assert.equal(planJob({ size: 'custom', width: 800, height: 600, quality: 'custom', samples: 32 }).samples, 32);
  const t = planJob({ stop: 'time', minutes: 2.5 });
  assert.equal(t.seconds, 150);
  assert.throws(() => planJob({ size: 'custom', width: 5000, height: 100 }), /at most 3840/);
  assert.throws(() => planJob({ size: 'custom', width: 8, height: 100 }), /at least 16/);
  assert.throws(() => planJob({ size: 'huge' }), /Size: one of/);
  assert.throws(() => planJob({ quality: 'custom', samples: 0 }), /Samples/);
  assert.throws(() => planJob({ stop: 'time', minutes: 0 }), /Time limit/);
});

test('progress words and the bar', () => {
  assert.equal(jobText({ state: 'queued', place: 2 }), 'Waiting (2nd in the queue)');
  assert.equal(jobText({ state: 'rendering', samples: 37, max: 256, elapsed: 14 }), 'Rendering 37 of 256 samples · 0:14');
  assert.equal(jobText({ state: 'rendering', samples: 900, max: 16384, seconds: 300, elapsed: 72 }), 'Rendering 900 samples · 1:12 of 5:00');
  assert.equal(jobText({ state: 'done', samples: 256, elapsed: 62, denoised: true }), 'Done: 256 samples · 1:02 · denoised');
  assert.equal(jobText({ state: 'failed', problem: 'No graphics card' }), 'No graphics card');
  assert.equal(jobFraction({ state: 'rendering', samples: 64, max: 256 }), 0.25);
  assert.equal(jobFraction({ state: 'rendering', seconds: 100, elapsed: 50, samples: 9, max: 16384 }), 0.5);
});

test('the gallery is kept with the design, outside the undo snapshots; a render whose picture is missing is dropped', () => {
  const doc = new Doc();
  const bytes = Uint8Array.from([137, 80, 78, 71, 1, 2, 3, 250]);
  const key = doc.putAsset(toBase64(bytes));
  doc.renders = [{ id: 'r1', name: 'Render1', w: 64, h: 36, format: 'png', samples: 8, asset: key, thumb: 'data:image/jpeg;base64,AA' }, { id: 'r2', name: 'Lost', asset: 'nope' }];
  // an undo step taken and undone does not take the render away
  doc.history.push('Something');
  doc.data.name = 'Changed';
  doc.history.undo();
  assert.equal(doc.renders.length, 2);
  const back = Doc.parse(doc.serialize());
  const g = cleanRenders(back.renders, (k) => back.assets.has(k));
  assert.deepEqual(g.map((r) => r.name), ['Render1']);
  assert.deepEqual(fromBase64(back.asset(g[0].asset)), bytes);
  assert.ok(!('renders' in back.data), 'not in the design\'s data (undo snapshots)');
  assert.equal(nextRenderName(g), 'Render2');
  assert.ok(!('renders' in JSON.parse(new Doc().serialize())), 'a design with no renders saves as before');
});

test('depth of field: off by default, kept in range, none for an orthographic camera, metres for the tracer', () => {
  const s = S.cleanScene({});
  assert.equal(s.dof, false);
  assert.equal(S.dofFor(s), null);
  const on = S.cleanScene({ dof: true, focusDistance: 100, fStop: 0.1 });
  assert.equal(on.fStop, 0.5);
  assert.deepEqual(S.dofFor(on), { fStop: 0.5, focusDistance: 2.54, apertureBlades: 0 });
  assert.equal(S.dofFor({ ...on, camera: 'orthographic' }), null);
  assert.deepEqual(S.sceneChanges(s, on).sort(), ['dof', 'fStop', 'focusDistance']);
  assert.equal(S.changeLabel(['fStop']), 'Change aperture');
  assert.equal(S.parseBox('fstop', 'f/2.8'), 2.8);
  assert.equal(S.parseBox('fstop', '11'), 11);
  assert.equal(S.fmtFStop(4), 'f/4');
});

test('the MP4 writer: ftyp, moov with every table, mdat with the frames; the sizes and offsets add up', () => {
  const avcC = Uint8Array.from([1, 0x64, 0x00, 0x28, 0xff, 0xe1, 0, 4, 0x67, 0x64, 0, 0x28, 1, 0, 4, 0x68, 0xee, 0x3c, 0x80]);
  const samples = [{ data: Uint8Array.from([0, 0, 0, 2, 0x65, 1]), key: true }, { data: Uint8Array.from([0, 0, 0, 1, 0x41]), key: false }, { data: Uint8Array.from([0, 0, 0, 1, 0x41, 9, 9]), key: false }];
  const mp4 = muxMP4({ width: 1280, height: 720, fps: 30, avcC, samples });
  const top = readBoxes(mp4);
  assert.deepEqual(top.map((b) => b.type), ['ftyp', 'moov', 'mdat']);
  assert.equal(top.reduce((a, b) => a + b.size, 0), mp4.length);
  const find = (list, ...path) => { let l = list, b = null; for (const t of path) { b = l.find((x) => x.type === t); l = b?.children || []; } return b; };
  const stbl = find(top, 'moov', 'trak', 'mdia', 'minf', 'stbl');
  assert.deepEqual(stbl.children.map((b) => b.type), ['stsd', 'stts', 'stss', 'stsc', 'stsz', 'stco']);
  const dv = new DataView(mp4.buffer);
  const stco = stbl.children.find((b) => b.type === 'stco');
  const off = dv.getUint32(stco.start + 16);
  assert.equal(off, top[2].start + 8, 'the chunk starts where mdat\'s frames do');
  assert.deepEqual([...mp4.subarray(off, off + 6)], [0, 0, 0, 2, 0x65, 1]);
  const stsz = stbl.children.find((b) => b.type === 'stsz');
  assert.equal(dv.getUint32(stsz.start + 16), 3);
  assert.deepEqual([0, 1, 2].map((k) => dv.getUint32(stsz.start + 20 + k * 4)), [6, 5, 7]);
  const stss = stbl.children.find((b) => b.type === 'stss');
  assert.equal(dv.getUint32(stss.start + 12), 1, 'one key frame');
  const avc1 = find(top, 'moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd', 'avc1');
  assert.equal(dv.getUint16(avc1.start + 32), 1280);
  assert.equal(dv.getUint16(avc1.start + 34), 720);
  assert.equal(avc1.children[0].type, 'avcC');
  const mdhd = find(top, 'moov', 'trak', 'mdia', 'mdhd');
  assert.equal(dv.getUint32(mdhd.start + 20), 30000, 'ticks a second');
  assert.equal(dv.getUint32(mdhd.start + 24), 3000, 'three frames of a thirtieth');
  const mvhd = find(top, 'moov', 'mvhd');
  assert.equal(dv.getUint32(mvhd.start + 24), 100, 'the movie lasts 100 ms');
  assert.equal(codecOf(avcC), 'avc1.640028');
  assert.throws(() => muxMP4({ width: 2, height: 2, fps: 30, avcC: new Uint8Array(2), samples }), /avcC/);
});

test('the video plan: sizes, frame rates, a GIF at most 1280 wide; refusals in words', () => {
  const p = videoPlan({ size: '1080p', fps: 30, seconds: 4 });
  assert.deepEqual([p.w, p.h, p.frames, p.codec], [1920, 1080, 120, 'avc1.640028']);
  const g = videoPlan({ size: '4k', fps: 25, seconds: 2, format: 'gif' });
  assert.deepEqual([g.w, g.h, g.frames], [1280, 720, 51]);
  assert.throws(() => videoPlan({ size: '1080p', fps: 29, seconds: 3 }), /Frame Rate/);
  assert.throws(() => videoPlan({ size: '1080p', fps: 30, seconds: 0 }), /no length/);
  assert.throws(() => videoPlan({ size: '1080p', fps: 60, seconds: 20, format: 'gif' }), /at most 600 frames/);
});
