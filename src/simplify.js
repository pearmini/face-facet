import {polygonArea} from "./polygon.js";
function pointLineDistance([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (!l2) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function step(points, chain, tolerance, first, last, keep) {
  let furthest = 0;
  let split = -1;
  const a = points[chain[first]];
  const b = points[chain[last]];
  for (let i = first + 1; i < last; i++) {
    const d = pointLineDistance(points[chain[i]], a, b);
    if (d > furthest) {
      furthest = d;
      split = i;
    }
  }
  if (split > 0 && furthest > tolerance) {
    keep[chain[split]] = true;
    step(points, chain, tolerance, first, split, keep);
    step(points, chain, tolerance, split, last, keep);
  }
}

function furthestFrom(points, index) {
  let best = -1;
  let found = index;
  for (let i = 0; i < points.length; i++) {
    const dx = points[i][0] - points[index][0];
    const dy = points[i][1] - points[index][1];
    const d = dx * dx + dy * dy;
    if (d > best) {
      best = d;
      found = i;
    }
  }
  return found;
}

// Douglas-Peucker over a closed ring. The ring is cut at its two most distant points and each
// half reduced separately, so every edge is measured — including the one joining the last point
// back to the first, which a plain polyline pass never looks at — and the result does not
// depend on the arbitrary index the contour tracer happened to start at.
export function simplify(points, tolerance) {
  const n = points.length;
  if (n < 3) return points.slice();

  const a = furthestFrom(points, furthestFrom(points, 0));
  const b = furthestFrom(points, a);
  const [start, end] = a < b ? [a, b] : [b, a];

  const keep = new Array(n).fill(false);
  keep[start] = true;
  keep[end] = true;

  const head = [];
  for (let i = start; i <= end; i++) head.push(i);
  const tail = [];
  for (let i = end; i < n; i++) tail.push(i);
  for (let i = 0; i <= start; i++) tail.push(i);

  step(points, head, tolerance, 0, head.length - 1, keep);
  step(points, tail, tolerance, 0, tail.length - 1, keep);

  return points.filter((_, i) => keep[i]);
}

// The ring at no more than count vertices, found by searching for the gentlest tolerance that
// gets there. Douglas-Peucker drops points in jumps, so the result is often a little under.
export function simplifyTo(points, count) {
  if (points.length <= count) return points.slice();
  let lo = 0;
  let hi = 0;
  for (const [x, y] of points) hi = Math.max(hi, Math.hypot(x - points[0][0], y - points[0][1]));
  let best = null;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    const simplified = simplify(points, mid);
    if (simplified.length > count) lo = mid;
    else {
      hi = mid;
      best = simplified;
    }
  }
  return best ?? simplify(points, hi);
}

// How far a corner stands off the line joining the two either side of it.
function offset(points, i) {
  const n = points.length;
  const a = points[(i - 1 + n) % n];
  const b = points[(i + 1) % n];
  const p = points[i];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  if (!length) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  return Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / length;
}

// Drops the corners that are not really corners.
//
// A corner standing almost in line with its neighbours costs nothing to keep while the shape is
// an outline, and shows up the moment the shape is cut into triangles: the sliver between it and
// the line is a triangle of its own, a needle lying against a proper one. Measured on the real
// portraits, these corners stand nought to four pixels off the line while an honest corner
// stands eleven to seven hundred, so they separate cleanly.
//
// `least` is how far a corner must stand off to be worth keeping. Half the gap that opens
// between triangles is the natural measure: a triangle thinner than that is pulled back further
// than its own width when the gap opens, and comes out inside out.
//
// `floor` is how small the shape may get in the process. The distance alone is no guide to what
// a corner is worth, because it is measured against the picture while the corner belongs to the
// shape: on a veil 1334 pixels wide the gap is 28, and a lobe of hair four tenths of a percent
// of the frame had a corner standing 14 pixels off its chord and carrying half the shape. By
// the letter of the rule it was not really a corner; it was half the lobe. Dropping it left the
// shape at 50%, and the separation pass — which does keep a floor, but measures it against what
// it was handed — ground that down to 39% of where the shape was placed. The seam it was trying
// to open came out at 23.8px against the 41.3px it was asking for.
//
// So a corner that is nearly in line is still kept when the shape cannot spare it.
export function prune(points, least, floor = 0) {
  let out = points;
  while (out.length > 3) {
    let worst = 0;
    for (let i = 1; i < out.length; i++) if (offset(out, i) < offset(out, worst)) worst = i;
    if (offset(out, worst) >= least) break;
    const next = out.filter((_, i) => i !== worst);
    if (floor > 0 && Math.abs(polygonArea(next)) < floor) break;
    out = next;
  }
  return out;
}
