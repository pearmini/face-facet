import {polygonArea} from "./polygon.js";

// The mask's set pixels, in image space, thinned by step. Everything here works from these
// rather than from a traced outline: a primitive approximates the area a region covers, so the
// area is what it is measured against.
export function maskPoints(mask, width, height, step = 3) {
  const sx = width / mask.width;
  const sy = height / mask.height;
  const channels = mask.channels ?? 1;
  const points = [];
  for (let y = 0; y < mask.height; y += step) {
    for (let x = 0; x < mask.width; x += step) {
      if (mask.data[(y * mask.width + x) * channels] > 127) points.push([x * sx, y * sy]);
    }
  }
  // How much area each sample stands for, so counts can be compared against polygon areas.
  return {points, weight: step * step * sx * sy};
}

function centroid(points) {
  let cx = 0;
  let cy = 0;
  for (const [x, y] of points) {
    cx += x;
    cy += y;
  }
  return [cx / points.length, cy / points.length];
}

// The direction the points are most spread along, by PCA.
function principalAxis(points) {
  const [cx, cy] = centroid(points);
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const [x, y] of points) {
    const dx = x - cx;
    const dy = y - cy;
    xx += dx * dx;
    xy += dx * dy;
    yy += dy * dy;
  }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  return {cx, cy, cos: Math.cos(angle), sin: Math.sin(angle)};
}

// The rectangle around the points, turned to sit square on their principal axis.
function orientedBox(points) {
  const {cx, cy, cos, sin} = principalAxis(points);
  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  for (const [x, y] of points) {
    const dx = x - cx;
    const dy = y - cy;
    const u = dx * cos + dy * sin;
    const v = -dx * sin + dy * cos;
    if (u < uMin) uMin = u;
    if (u > uMax) uMax = u;
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
  }
  const back = (u, v) => [cx + u * cos - v * sin, cy + u * sin + v * cos];
  return {corners: [back(uMin, vMin), back(uMax, vMin), back(uMax, vMax), back(uMin, vMax)], back};
}

// A rectangle, and the four triangles made by folding one of its edges to that edge's midpoint.
// Collapsing the narrow end of a tapering shape gives a triangle that runs along it, which is
// what a lock of hair or a neck wants; a squarer region keeps the rectangle instead.
function candidates(points) {
  const {corners} = orientedBox(points);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const out = [{type: "rectangle", points: corners}];
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    const c = corners[(i + 2) % 4];
    const d = corners[(i + 3) % 4];
    out.push({type: "triangle", points: [mid(a, b), c, d]});
  }
  return out;
}

function inside([px, py], polygon) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// Area the primitive and the region disagree over: what it misses plus what it spills. Kept as
// an area rather than a ratio so the error of one piece can be weighed against another's —
// a ratio is measured against whatever that piece happens to cover, which makes a small ragged
// piece look worse than a large one that is quietly wrong over a much bigger area.
function misfit(polygon, points, weight) {
  let covered = 0;
  for (const p of points) if (inside(p, polygon)) covered++;
  const missed = (points.length - covered) * weight;
  const spilled = Math.max(0, polygonArea(polygon) - covered * weight);
  return missed + spilled;
}

// The rectangle or triangle that disagrees least with these points.
export function fitPrimitive(points, weight) {
  let best = null;
  for (const candidate of candidates(points)) {
    const error = misfit(candidate.points, points, weight);
    if (!best || error < best.error) best = {...candidate, error};
  }
  return best;
}

// Separating axis test. Both shapes are convex, so they are apart if any edge normal of either
// one leaves a gap between their shadows.
export function overlaps(a, b) {
  for (const polygon of [a, b]) {
    for (let i = 0; i < polygon.length; i++) {
      const [x0, y0] = polygon[i];
      const [x1, y1] = polygon[(i + 1) % polygon.length];
      const nx = y0 - y1;
      const ny = x1 - x0;
      let aMin = Infinity;
      let aMax = -Infinity;
      let bMin = Infinity;
      let bMax = -Infinity;
      for (const [x, y] of a) {
        const d = x * nx + y * ny;
        if (d < aMin) aMin = d;
        if (d > aMax) aMax = d;
      }
      for (const [x, y] of b) {
        const d = x * nx + y * ny;
        if (d < bMin) bMin = d;
        if (d > bMax) bMax = d;
      }
      if (aMax <= bMin || bMax <= aMin) return false;
    }
  }
  return true;
}

function scale(polygon, k) {
  const [cx, cy] = centroid(polygon);
  return polygon.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
}

// Spilling past a region is wanted; spilling into another primitive is not. A primitive that
// lands on one already placed is drawn back towards its own centre until it is clear, which
// keeps it the shape it was rather than clipping a corner off it.
export function shrinkToClear(polygon, placed, steps = 7) {
  if (!placed.some((other) => overlaps(polygon, other))) return polygon;
  let lo = 0;
  let hi = 1;
  let best = null;
  for (let i = 0; i < steps; i++) {
    const mid = (lo + hi) / 2;
    const candidate = scale(polygon, mid);
    if (placed.some((other) => overlaps(candidate, other))) hi = mid;
    else {
      lo = mid;
      best = candidate;
    }
  }
  return best;
}

const SPLIT_DIRECTIONS = 6;
const SPLIT_POSITIONS = 5;

function thin(points, most) {
  if (points.length <= most) return points;
  const stride = Math.ceil(points.length / most);
  return points.filter((_, i) => i % stride === 0);
}

// Cuts a region in two along the straight line that leaves the two halves the best pair of
// primitives. Both the angle of the cut and where along it to cut are searched, because
// neither can be guessed from the region's own axis: a hat is wider than it is tall, so its
// principal axis runs across it, while the cut it actually wants is the one that takes the
// point off the top. Candidates are judged on a thinned sample, then the chosen line divides
// every point.
export function bestSplit(points, weight) {
  const sample = thin(points, 600);
  const sampleWeight = weight * (points.length / sample.length);
  let best = null;

  for (let d = 0; d < SPLIT_DIRECTIONS; d++) {
    const angle = (Math.PI * d) / SPLIT_DIRECTIONS;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let lo = Infinity;
    let hi = -Infinity;
    for (const [x, y] of sample) {
      const u = x * cos + y * sin;
      if (u < lo) lo = u;
      if (u > hi) hi = u;
    }
    if (hi - lo < 1e-9) continue;
    for (let s = 1; s <= SPLIT_POSITIONS; s++) {
      const at = lo + ((hi - lo) * s) / (SPLIT_POSITIONS + 1);
      const a = [];
      const b = [];
      for (const p of sample) (p[0] * cos + p[1] * sin < at ? a : b).push(p);
      if (a.length < 4 || b.length < 4) continue;
      const error = fitPrimitive(a, sampleWeight).error + fitPrimitive(b, sampleWeight).error;
      if (!best || error < best.error) best = {error, cos, sin, at};
    }
  }
  if (!best) return null;

  const a = [];
  const b = [];
  for (const p of points) (p[0] * best.cos + p[1] * best.sin < best.at ? a : b).push(p);
  return a.length && b.length ? [a, b] : null;
}
