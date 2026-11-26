import earcut from "earcut";
import {polygonArea, ringsArea} from "./polygon.js";

function convexHull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

// How solid a shape is: its area against the smallest convex outline around it. One for
// anything convex, falling away as it hollows out.
export function convexity(points) {
  const hull = polygonArea(convexHull(points));
  return hull > 0 ? Math.min(1, polygonArea(points) / hull) : 1;
}

function edgeKey(a, b) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

// Walks a ring of vertex indices and returns the polygon it traces.
function ringPoints(ring, vertices) {
  return ring.map((i) => vertices[i]);
}

// Sews two rings of indices along the edge they share, dropping it.
function join(a, b, u, v) {
  const find = (ring, from, to) => {
    for (let i = 0; i < ring.length; i++) {
      if (ring[i] === from && ring[(i + 1) % ring.length] === to) return i;
    }
    return -1;
  };
  let i = find(a, u, v);
  let [from, to] = [u, v];
  if (i < 0) {
    i = find(a, v, u);
    [from, to] = [v, u];
  }
  if (i < 0) return null;
  const j = find(b, to, from);
  if (j < 0) return null;
  const out = [];
  for (let k = 0; k < a.length; k++) out.push(a[(i + 1 + k) % a.length]);
  for (let k = 1; k < b.length - 1; k++) out.push(b[(j + 1 + k) % b.length]);
  return out;
}

// Splits a region into a few lobes that are each close to convex.
//
// A concave region described by only a handful of points loses the thing that made it that
// shape: hair arching over a head, reduced to five points, fills in the arch. Cut into lobes
// first — a fall either side and the crown between them — and each lobe is a plain shape that
// a handful of points suits.
//
// Triangulating and growing the pieces back is what makes the lobes fall where the shape bends,
// rather than at some arbitrary cut. earcut takes the holes directly, so a region wrapped right
// round another decomposes without special handling. Pieces merge while the result stays within
// `solidity` of convex, so the lobes come out as whole as they can be without turning concave
// again; at 1 this is a strict convex decomposition, and lower leaves fewer, looser lobes.
export function decompose(rings, {solidity = 0.9} = {}) {
  // A region already solid enough is left whole. Without this it is cut up and grown back
  // anyway, and the greedy merge can strand a crumb it cannot reabsorb without dipping under
  // the threshold on the way — a pair of shoulders at 0.76 came back as 3% and 97%.
  //
  // Measured against the area the rings actually enclose, so a region wrapped round another
  // counts as the hollow shape it is and still gets split.
  if (ringsArea(rings) >= polygonArea(convexHull(rings[0])) * solidity) return [rings[0]];

  const vertices = [];
  const coords = [];
  const holes = [];
  for (const ring of rings) {
    if (ring !== rings[0]) holes.push(vertices.length);
    for (const p of ring) {
      vertices.push(p);
      coords.push(p[0], p[1]);
    }
  }
  const indices = earcut(coords, holes);
  if (!indices.length) return [rings[0]];

  let pieces = [];
  for (let i = 0; i < indices.length; i += 3) pieces.push([indices[i], indices[i + 1], indices[i + 2]]);

  // Every edge shared by two different pieces is a candidate to dissolve. Each merge takes two
  // pieces and leaves one, so the count falls every pass and the loop has to end; the bound is
  // there only so a ring that somehow confuses the bookkeeping cannot hang the page.
  for (let pass = pieces.length; pass > 0 && pieces.length > 1; pass--) {
    const owner = new Map();
    for (let p = 0; p < pieces.length; p++) {
      const ring = pieces[p];
      for (let i = 0; i < ring.length; i++) {
        const key = edgeKey(ring[i], ring[(i + 1) % ring.length]);
        if (!owner.has(key)) owner.set(key, []);
        owner.get(key).push(p);
      }
    }
    let best = null;
    for (const [key, list] of owner) {
      if (list.length !== 2) continue;
      const [a, b] = list;
      // A ring that doubles back lists one of its own edges twice. Merging a piece with
      // itself removes one and adds one, so the count never falls and the loop never ends.
      if (a === b) continue;
      const [u, v] = key.split(":").map(Number);
      const joined = join(pieces[a], pieces[b], u, v);
      if (!joined || joined.length < 3) continue;
      if (new Set(joined).size !== joined.length) continue;
      const score = convexity(ringPoints(joined, vertices));
      if (score < solidity) continue;
      // Dissolve the edge that leaves the roundest piece, so lobes grow evenly.
      if (!best || score > best.score) best = {a, b, joined, score};
    }
    if (!best) break;
    pieces = pieces.filter((_, i) => i !== best.a && i !== best.b).concat([best.joined]);
  }

  return pieces.map((ring) => ringPoints(ring, vertices)).filter((points) => polygonArea(points) > 0);
}
