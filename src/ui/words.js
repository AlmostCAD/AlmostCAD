// (0.116.0 m116) Counts in words, shared by the dialogs: "1 edge", "3 edges", "2 bodies"; a pick list as "2 curves, 1 edge".
/** A count and its word: plural(1, 'edge') = "1 edge", plural(2, 'body', 'bodies') = "2 bodies". */
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const KIND_WORDS = { sketchCurve: ['curve', 'curves'], edge: ['edge', 'edges'], profile: ['profile', 'profiles'], face: ['face', 'faces'], body: ['body', 'bodies'], comp: ['component', 'components'] };
/** The picks of a selection box counted by kind, in `order` ("2 curves, 1 edge"); '' when there are none. */
export function pickCount(items, order = Object.keys(KIND_WORDS)) {
  const n = new Map();
  for (const it of items || []) if (Object.hasOwn(KIND_WORDS, it.kind)) n.set(it.kind, (n.get(it.kind) || 0) + 1);
  return order.filter((k) => n.get(k)).map((k) => plural(n.get(k), ...KIND_WORDS[k])).join(', ');
}
