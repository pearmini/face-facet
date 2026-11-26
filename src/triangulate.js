import earcut from "earcut";

export function triangulate(polygon) {
  const coords = polygon.flatMap((p) => [p[0], p[1]]);
  const indices = earcut(coords);
  const triangles = [];
  for (let i = 0; i < indices.length; i += 3) {
    triangles.push([indices[i], indices[i + 1], indices[i + 2]]);
  }
  return triangles;
}

function edgeKey(a, b) {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function buildAdjacency(triangles) {
  const edgeMap = new Map();
  for (let ti = 0; ti < triangles.length; ti++) {
    const tri = triangles[ti];
    for (let e = 0; e < 3; e++) {
      const key = edgeKey(tri[e], tri[(e + 1) % 3]);
      if (!edgeMap.has(key)) edgeMap.set(key, []);
      edgeMap.get(key).push(ti);
    }
  }
  const pairs = [];
  for (const [key, tris] of edgeMap) {
    if (tris.length === 2) {
      const [v1, v2] = key.split("-").map(Number);
      pairs.push({t1: tris[0], t2: tris[1], edge: [v1, v2]});
    }
  }
  return pairs;
}

// Index of the directed edge u->v along a ring, or -1.
function findEdge(ring, u, v) {
  for (let i = 0, n = ring.length; i < n; i++) {
    if (ring[i] === u && ring[(i + 1) % n] === v) return i;
  }
  return -1;
}

// Sews two rings along a shared edge, dropping it. Returns null when the edge is not on the
// boundary of both, which happens once earlier merges have buried it inside a polygon.
function mergePolygonsByEdge(p1, p2, [ev1, ev2]) {
  let i = findEdge(p1, ev1, ev2);
  let [a, b] = [ev1, ev2];
  if (i < 0) {
    i = findEdge(p1, ev2, ev1);
    [a, b] = [ev2, ev1];
  }
  if (i < 0) return null;

  const j = findEdge(p2, b, a);
  if (j < 0) return null;

  const n1 = p1.length;
  const n2 = p2.length;
  const result = [];
  for (let k = 0; k < n1; k++) result.push(p1[(i + 1 + k) % n1]); // b … a
  for (let k = 1; k < n2 - 1; k++) result.push(p2[(j + 1 + k) % n2]); // a … b, ends excluded
  return result;
}

function shuffle(array, random) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Merges adjacent triangles into larger polygons at random, so a region reads as a mix of
// triangles and bigger facets. Merges chain: a polygon can keep absorbing neighbours.
export function mergeTriangles(triangles, {random, rate = 0}) {
  if (rate <= 0) return triangles.map((tri) => [...tri]);
  const polygons = triangles.map((tri) => [...tri]);
  const owner = triangles.map((_, i) => i);
  const alive = new Set(polygons.keys());

  for (const {t1, t2, edge} of shuffle(buildAdjacency(triangles), random)) {
    if (random() > rate) continue;
    const a = owner[t1];
    const b = owner[t2];
    if (a === b) continue;
    const merged = mergePolygonsByEdge(polygons[a], polygons[b], edge);
    if (!merged) continue;
    polygons[a] = merged;
    for (let k = 0; k < owner.length; k++) if (owner[k] === b) owner[k] = a;
    alive.delete(b);
  }

  return [...alive].map((i) => polygons[i]);
}
