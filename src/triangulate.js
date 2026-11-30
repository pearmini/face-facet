import earcut from "earcut";
import {polygonArea} from "./polygon.js";

// How far a corner may travel when a gap is opened, as a multiple of the gap itself.
const MAX_REACH = 4;

// Past this many corners the search is not worth its cost, and ear clipping takes over.
const MAX_EXACT = 10;
const MAX_CANDIDATES = 20000;

// How poor a triangle is: perimeter squared over area. Lowest for an equilateral one, at about
// 20.8, and climbing without bound as it flattens into a splinter.
function badness(a, b, c) {
  const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
  if (area <= 1e-9) return Infinity;
  const perimeter =
    Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1]) + Math.hypot(a[0] - c[0], a[1] - c[1]);
  return (perimeter * perimeter) / area;
}

function side(a, b, p) {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

function crosses(a, b, c, d) {
  const s1 = side(a, b, c);
  const s2 = side(a, b, d);
  const s3 = side(c, d, a);
  const s4 = side(c, d, b);
  return s1 * s2 < 0 && s3 * s4 < 0;
}

function contains(polygon, [px, py]) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// A chord may only be used if it stays inside the shape and crosses no edge.
function usable(polygon, i, j) {
  const n = polygon.length;
  if ((i + 1) % n === j || (j + 1) % n === i) return true;
  const a = polygon[i];
  const b = polygon[j];
  for (let k = 0; k < n; k++) {
    const l = (k + 1) % n;
    if (k === i || k === j || l === i || l === j) continue;
    if (crosses(a, b, polygon[k], polygon[l])) return false;
  }
  return contains(polygon, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
}

// The triangulation that spreads best over the shape.
//
// Ear clipping takes the first ear it finds, which on a plain shape collapses into a fan from
// one corner: every triangle a wedge pivoting on the same point, so the fill reads as a
// starburst rather than as facets. At these sizes every way of cutting the shape can simply be
// tried, and the best kept.
//
// Judged in three parts, in order. The poorest triangle comes first, since one splinter spoils
// the set. Then how many triangles meet at the busiest corner, which is the fan itself — and it
// comes free, because the fan and the spread almost always tie on the first measure: an octagon
// goes from six triangles on one corner to three without its worst triangle changing at all.
// Total poorness settles anything still level.
function spreadTriangulation(polygon) {
  const n = polygon.length;
  const memo = new Map();

  const ways = (i, j) => {
    if (j <= i + 1) return [[]];
    const key = i * n + j;
    if (memo.has(key)) return memo.get(key);
    const out = [];
    for (let k = i + 1; k < j; k++) {
      if (k !== i + 1 && !usable(polygon, i, k)) continue;
      if (k !== j - 1 && !usable(polygon, k, j)) continue;
      if (!Number.isFinite(badness(polygon[i], polygon[k], polygon[j]))) continue;
      for (const left of ways(i, k)) {
        for (const right of ways(k, j)) {
          out.push([[i, k, j], ...left, ...right]);
          if (out.length > MAX_CANDIDATES) return (memo.set(key, out), out);
        }
      }
    }
    memo.set(key, out);
    return out;
  };

  let best = null;
  for (const triangles of ways(0, n - 1)) {
    if (!triangles.length) continue;
    let worst = 0;
    let total = 0;
    const meeting = new Map();
    for (const [a, b, c] of triangles) {
      const score = badness(polygon[a], polygon[b], polygon[c]);
      worst = Math.max(worst, score);
      total += score;
      for (const v of [a, b, c]) meeting.set(v, (meeting.get(v) ?? 0) + 1);
    }
    if (!Number.isFinite(worst)) continue;
    const hub = Math.max(...meeting.values());
    // Two ways of cutting that tie mathematically still differ in the last bits, so a plain
    // equality test never sees the tie and the later measures never get to decide.
    const close = best && Math.abs(worst - best.worst) <= Math.max(worst, best.worst) * 1e-9;
    const wins = !best || (close ? hub < best.hub || (hub === best.hub && total < best.total) : worst < best.worst);
    if (wins) best = {triangles, worst, hub, total};
  }
  return best?.triangles ?? null;
}

export function triangulate(polygon) {
  if (polygon.length <= MAX_EXACT) {
    const spread = spreadTriangulation(polygon);
    if (spread) return spread;
  }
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

// Pulls a triangle back from the cuts that made it, leaving the edges it inherited from the
// shape's own outline exactly where they are.
//
// So the silhouette stays whole and gaps appear only along the cuts, which is what a shape
// broken into facets looks like. Which edges are cuts is known rather than guessed: the
// triangles are indices into the shape, so an edge between neighbouring indices came from the
// outline and any other was a cut.
//
// Both triangles either side of a cut pull back by half, so the gap between them is the whole.
export function openCuts(triangle, polygon, distance) {
  const points = triangle.map((i) => polygon[i]);
  const n = polygon.length;
  const cuts = triangle.map((a, k) => {
    const b = triangle[(k + 1) % 3];
    return !((a + 1) % n === b || (b + 1) % n === a);
  });
  return openEdges(points, cuts, distance);
}

// Pulls the flagged edges of a piece inward, leaving the rest exactly where they are.
//
// Each corner moves to wherever its two edges now meet, so an edge that was not flagged keeps
// the line it was on and the shape's own silhouette is untouched. Both pieces either side of a
// cut pull back half the distance, so the gap between them is the whole.
export function openEdges(points, cuts, distance) {
  if (!(distance > 0) || !cuts.some(Boolean)) return points;
  const n = points.length;

  let cx = 0;
  let cy = 0;
  for (const [x, y] of points) {
    cx += x;
    cy += y;
  }
  cx /= n;
  cy /= n;

  const lines = points.map((a, k) => {
    const b = points[(k + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    let nx = -dy / length;
    let ny = dx / length;
    if ((cx - a[0]) * nx + (cy - a[1]) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    const d = cuts[k] ? distance / 2 : 0;
    return {x: a[0] + nx * d, y: a[1] + ny * d, dx, dy};
  });

  const out = [];
  for (let k = 0; k < n; k++) {
    const p = lines[(k - 1 + n) % n];
    const q = lines[k];
    const den = p.dx * q.dy - p.dy * q.dx;
    if (Math.abs(den) < 1e-9) {
      out.push([q.x, q.y]);
      continue;
    }
    const t = ((q.x - p.x) * q.dy - (q.y - p.y) * q.dx) / den;
    const met = [p.x + p.dx * t, p.y + p.dy * t];
    const was = points[k];
    const ran = Math.hypot(met[0] - was[0], met[1] - was[1]);
    // Two edges meeting at a shallow angle meet, once moved apart, a very long way from where
    // they met before. A piece of a veil came back with a corner at x = -3127 on an image
    // 1334 across, drawn as a band clean through the picture.
    //
    // Past this the corner stays where it was, rather than moving part of the way along the
    // line towards where they now meet. Moving it along that line was tried and collapsed the
    // gaps: the two pieces either side of a cut have to land on the same displaced line, and
    // a corner partway along it is on neither. Left alone it is at worst a point where the
    // gap closes, which is a great deal better than a band across the picture.
    out.push(Number.isFinite(ran) && ran <= MAX_REACH * distance ? met : was);
  }
  return out;
}

// Drops the corners whose only effect is to add a needle.
//
// Cutting a shape in two can leave a splinter beside a proper triangle. Dropping the splinter
// afterwards leaves a notch in the shape; dropping the corner behind it leaves the shape whole,
// as one triangle instead of two, and keeps the ground the splinter stood on.
//
// Which corner that is cannot be read off the outline — these corners stand as far off the line
// through their neighbours as honest ones do — so it is found by consequence: cut the shape up,
// find a piece too small to draw, and if some corner of it belongs to no other piece, that
// corner is what put it there. A splinter with no such corner is left for the caller, since
// removing any of its corners would take a neighbouring triangle apart too.
//
// `least` is the smallest a cut triangle may be, and `gap` the width that opens between them.
export function withoutNeedles(polygon, least, gap) {
  let out = polygon;
  for (let guard = polygon.length; guard > 0 && out.length > 3; guard--) {
    const n = out.length;
    let corner = -1;
    for (const triangle of triangulate(out)) {
      if (polygonArea(openCuts(triangle, out, gap)) >= least) continue;
      // A corner the rest of the shape does not depend on: both of its neighbours around the
      // outline are the triangle's other two corners.
      const only = triangle.find((v) => {
        const rest = triangle.filter((u) => u !== v);
        return rest.length === 2 && rest.every((u) => (u + 1) % n === v || (v + 1) % n === u);
      });
      if (only !== undefined) {
        corner = only;
        break;
      }
    }
    if (corner < 0) break;
    out = out.filter((_, i) => i !== corner);
  }
  return out;
}
