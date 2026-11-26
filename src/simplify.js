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
