// Design section 9 (a): a building made in the engine's own kernel (create_level, create_elements, create_hosted),
// written by its IFC writer, and read back by our reading step. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readBuilding, listElements, propertiesOf, levelsOf } from '../src/building/index.js';
import { loadEngine } from '../src/building/engine.js';

const B = await loadEngine();
let head = { modelId: 'k', revision: 0, elements: {}, connections: [], settings: B.DEFAULT_SETTINGS };
let n = 0;
const log = [];
function run(cmd) {
  const p = B.commandSchema.safeParse(cmd);
  assert.ok(p.success, `${cmd.type}: ${p.error?.issues?.[0]?.message}`);
  const d = B.withUpgradePolicy(() => true, () => B.planCommit(head, [], { idempotencyKey: `k${++n}`, baseRevision: head.revision, actor: { id: 'me', name: 'me', kind: 'agent' }, command: p.data }, () => '2026-11-10T00:00:00.000Z', log));
  assert.ok(d.ok, `${cmd.type} refused: ${d.error?.message}`);
  head = d.model; log.push(d.changeset);
}
run({ type: 'create_level', levelId: 'L1', name: 'Level 1', elevationMm: 0 });
run({ type: 'create_level', levelId: 'L2', name: 'Level 2', elevationMm: 3000 });
run({ type: 'create_elements', idPrefix: 'w', kind: 'wall', levelId: 'L1', points: [{ x: 0, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 4000 }, { x: 0, y: 4000 }], closed: true, size: { thicknessMm: 152.4 } });
run({ type: 'create_hosted', elementId: 'd', kind: 'opening', openingType: 'door', hostId: 'w-1', s: 1500, side: 1, size: { widthMm: 900 } });
run({ type: 'create_hosted', elementId: 'win', kind: 'opening', openingType: 'window', hostId: 'w-2', s: 2000, side: 1, size: { widthMm: 1200 } });

const out = B.exportIfc({ model: head, project: { id: '0b7f4c52-6a1e-4d2b-9a43-5d2f0c9e7a11', name: 'Made up', number: '1' }, timeStamp: '2026-11-04T00:00:00' });

test('their writer\'s IFC reads back as the same walls, a door and a window, on two levels', async () => {
  const { building: b } = await readBuilding(out.text, { name: 'kernel', engine: B });
  const c = Object.fromEntries(b.report.kinds.map((k) => [k.kind, k.real]));
  assert.equal(c.wall, 4);
  assert.equal(c.door, 1);
  assert.equal(c.window, 1);
  assert.deepEqual(levelsOf(b).map((l) => l.name), ['Level 1', 'Level 2']);
  assert.equal(levelsOf(b)[1].elevationMm, 3000);
  const walls = listElements(b, { kind: 'wall' }).items;
  const total = walls.reduce((s, w) => s + propertiesOf(b, w.id).rows.find((r) => r.key === 'length').value, 0);
  assert.ok(Math.abs(total - 20000) < 300, `the four walls add up to the perimeter (${total})`);
  const thick = propertiesOf(b, walls[0].id).rows.find((r) => r.key === 'thickness').value;
  assert.ok(Math.abs(thick - 152.4) < 1, `thickness ${thick}`);
  const d = listElements(b, { kind: 'door' }).items[0];
  assert.ok(propertiesOf(b, d.id).rows.some((r) => r.key === 'host'), 'the door has its host wall');
  const size = propertiesOf(b, d.id).rows.find((r) => r.key === 'size').value;
  assert.ok(Math.abs(size[0] - 900) < 2, `door width ${size[0]}`);
});
