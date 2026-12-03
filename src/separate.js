import polygonClipping from "polygon-clipping";
import {polygonArea} from "./polygon.js";

// Overlap smaller than this is a rounding artefact of the clipper, not a collision.
const MIN_OVERLAP = 1;

// How far a corner may travel, as a multiple of the distance its edge was asked to move. Two
// neighbouring edges that run nearly parallel to the one being moved meet almost nowhere, and
// their intersection shoots off across the image; past this the corner is simply slid along
// instead.
const MAX_REACH = 1.6;

// A move shorter than this changes nothing anyone can see, and counting it as progress keeps
// the loop running over collisions it is not actually fixing.
const MIN_MOVE = 0.25;

// Passes over every pair. Freeing a shape from one neighbour can press it into a third, so the
// work is repeated; it settles in two or three on real portraits.
const PASSES = 6;

// Each edge as a point, a direction and the normal that aims into the shape.
//
// Which side is in comes from the winding, not from the centroid: a shape only has to be a
// little concave for its centroid to fall on the wrong side of an edge, and then that edge is
// pushed outward instead of in. One lobe here grew by a third that way, pass after pass, and
// the neighbour it was supposed to be clearing never got free of it.
function edges(points) {
  let sum = 0;
  for (let i = 0, n = points.length; i < n; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    sum += x0 * y1 - x1 * y0;
  }
  const turn = sum >= 0 ? 1 : -1;
  return points.map((a, k) => {
    const b = points[(k + 1) % points.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    return {a, dx, dy, nx: (-dy / length) * turn, ny: (dx / length) * turn};
  });
}

function meet(p, q) {
  const den = p.dx * q.dy - p.dy * q.dx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((q.a[0] - p.a[0]) * q.dy - (q.a[1] - p.a[1]) * q.dx) / den;
  return [p.a[0] + p.dx * t, p.a[1] + p.dy * t];
}

// Slides one edge into the shape, leaving every other edge on the line it was already on. The
// two corners at either end of it move to wherever their neighbouring edges now meet it, so the
// shape keeps exactly the corners it had.
function insetEdge(points, k, distance) {
  const n = points.length;
  const list = edges(points);
  const moved = {...list[k], a: [list[k].a[0] + list[k].nx * distance, list[k].a[1] + list[k].ny * distance]};
  const before = list[(k - 1 + n) % n];
  const after = list[(k + 1) % n];

  const slide = (p) => [p[0] + list[k].nx * distance, p[1] + list[k].ny * distance];
  const reach = MAX_REACH * Math.abs(distance);
  const corner = (line, fallback) => {
    const point = meet(line, moved);
    if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return slide(fallback);
    return Math.hypot(point[0] - fallback[0], point[1] - fallback[1]) > reach ? slide(fallback) : point;
  };

  const out = points.map((p) => [...p]);
  out[k] = corner(before, points[k]);
  out[(k + 1) % n] = corner(after, points[(k + 1) % n]);
  return out;
}

function side(a, b, p) {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

// Whether a ring crosses itself. Insetting an edge of a concave shape can carry it past a far
// side and fold the shape over, and a folded ring measures a plausible area while drawing as
// two pieces of one region lying on top of each other. Nothing checked for it before.
function folded(points) {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = points[j];
      const d = points[(j + 1) % n];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}

// Pulls one corner of a shape inward along the line that splits its two edges.
//
// Sliding a whole edge was the only move the pass had, and on a shape of many corners that
// moves hundreds of pixels of outline to fix a pinch a few pixels across. Where the overlap
// is a corner poking into a neighbour rather than an edge lying across one, it does not fix
// it at all: a hat and a hair stayed crossed by 1766 square pixels while the pass reported
// moving 48.8px and 125.0px for no clearance. Taking the corner back changes the shape only
// where the trouble is, and leaves the corner count alone.
function pullCorner(points, k, distance) {
  const n = points.length;
  const at = points[k];
  const away = (from) => {
    const dx = at[0] - from[0];
    const dy = at[1] - from[1];
    const length = Math.hypot(dx, dy) || 1;
    return [dx / length, dy / length];
  };
  const [ax, ay] = away(points[(k - 1 + n) % n]);
  const [bx, by] = away(points[(k + 1) % n]);
  let nx = ax + bx;
  let ny = ay + by;
  const length = Math.hypot(nx, ny);
  if (length < 1e-9) return null;
  nx /= length;
  ny /= length;
  const out = points.map((p) => [...p]);
  out[k] = [at[0] - nx * distance, at[1] - ny * distance];
  return out;
}

function intersect(a, b) {
  try {
    return polygonClipping.intersection([a], [b]);
  } catch {
    return [];
  }
}

// The cheapest edge to move, and how far it would have to go.
//
// A wedge pressed into a shape has to be pushed out across one of its edges, and the edge it
// came in through is the one it sits closest to: measured from any other, the same wedge lies
// much deeper and that edge would have to travel much further to clear it. So the least
// distance over all the edges names the edge as well as the move, and the shape gives up as
// little of itself as the collision allows.
//
// Only an edge the whole wedge stands in front of will do. Sliding an edge inward sweeps the
// band between where it was and where it lands, so it can only clear what lies in that band; a
// shape bent round on itself has edges the wedge sits entirely behind, and those measure as the
// shallowest of all while moving them does nothing at all. One lobe picked such an edge and
// gave away ground on every pass without ever getting free.
function shallowest(points, wedge) {
  const list = edges(points);
  const able = [];
  for (let k = 0; k < list.length; k++) {
    const {a, nx, ny} = list[k];
    let near = Infinity;
    let far = 0;
    for (const [x, y] of wedge) {
      const depth = (x - a[0]) * nx + (y - a[1]) * ny;
      if (depth < near) near = depth;
      if (depth > far) far = depth;
    }
    if (near < -MIN_MOVE) continue;
    able.push({edge: k, depth: far});
  }
  // Every edge that could work, cheapest first.
  //
  // Only the cheapest is used. Trying each in turn until one parted the shapes was measured
  // and was worse: the pass made large arbitrary moves that distorted the outline, and on a
  // concave shape folded it over itself so that two pieces of the same region overlapped.
  return able.sort((a, b) => a.depth - b.depth);
}

function pointToSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

// The edges standing nearest to another shape, and how much room is left between them.
//
// Two shapes that do not overlap can still be touching, and a seam that only opens where the
// geometry collided leaves the rest of the picture looking welded together: a fall of hair
// resting exactly against the nose never overlapped it, so nothing moved. Distance asks the
// question overlap cannot.
//
// `edges` rather than one edge, because the nearest distance is very often a tie and the first
// edge to reach it is not reliably the one facing the neighbour. A corner shared by both shapes
// stands at distance zero from *both* of this shape's edges that meet there, and only one of
// them points at the neighbour; insetting the other slides the shape along a wall it is already
// flush with and buys nothing. `commit` catches that and refuses the move — but with a single
// edge on offer there was nothing left to try, so the pair simply stayed welded.
//
// That is not an exotic case. Splitting a region into lobes leaves them sharing a whole border,
// corners included, so every pair of lobes hit it: two falls of hair on a reported portrait were
// drawn touching at exactly 0.00px with a seam of 25px asked for. Handing back every tied edge
// lets the caller try them in turn and keep the first that actually buys clearance.
function closest(points, other) {
  const measured = points.map((a, k) => {
    const b = points[(k + 1) % points.length];
    let distance = Infinity;
    for (let j = 0; j < other.length; j++) {
      const c = other[j];
      const d = other[(j + 1) % other.length];
      distance = Math.min(
        distance,
        pointToSegment(c, a, b),
        pointToSegment(d, a, b),
        pointToSegment(a, c, d),
        pointToSegment(b, c, d),
      );
    }
    return {edge: k, distance};
  });
  if (!measured.length) return null;
  const least = Math.min(...measured.map((d) => d.distance));
  // Tied within the smallest move worth making: below that the two are the same approach seen
  // from two edges, not two different approaches.
  // Nearest first, so the edge this used to return on its own is still the one tried first and
  // the rest are only fallbacks. Sorting on distance alone — rather than taking them in the
  // order they were measured — is what keeps that true: a tie is within MIN_MOVE, not equal.
  const edges = measured
    .filter((d) => d.distance <= least + MIN_MOVE)
    .sort((a, b) => a.distance - b.distance)
    .map((d) => d.edge);
  return {edge: edges[0], distance: least, edges};
}

// How two shapes stand to one another, as a single number that rises as they come apart:
// negative while they cross, and the room between them once they do not.
function clearance(a, b) {
  let overlap = 0;
  for (const piece of intersect(a, b)) {
    const area = polygonArea(piece[0]);
    if (area > MIN_OVERLAP) overlap += area;
  }
  if (overlap > 0) return -overlap;
  return closest(a, b)?.distance ?? Infinity;
}

// Pulls outlines apart by insetting the edge that stands closest to the next shape along.
//
// Simplification is what puts them on top of each other: two regions share a border in the mask,
// and reduced to a handful of corners each they pull that border to two different places. Adding
// corners is the first answer and it runs out — a shape can escalate past its ceiling and still
// never clear — so the overlap that survives is taken out of the geometry directly.
//
// Shapes in `fixed` do not move: the features are placed first and carry the likeness, so a
// region meeting an eye gives way entirely. Two regions each give half, which is how the gaps
// between triangles inside a single shape already open.
//
// `gap` is the clearance every shape keeps from every other, whether they were overlapping or
// merely touching. `floor` is how much of its own area a shape must keep — a shape wedged
// between two neighbours would otherwise be insetted away to nothing, and leaving one overlap in
// place is better than losing the shape.
export function separate(
  polygons,
  {fixed = [], gap = 0, passes = PASSES, floor = 0.6, notes = null, start = null} = {},
) {
  const shapes = polygons.map((points) => [...points]);
  const flatName = (i, movable = true) => (movable ? `shape ${i}` : `feature ${i}`);
  // What `floor` is measured against. The caller can hand over the areas the shapes had before
  // any of this began, because this pass is run more than once: measuring afresh each time
  // lets the floor compound, and two rounds at 0.45 left a shape at 19% of the size it was
  // placed at rather than the 45% the option promises.
  const original = start ?? shapes.map(polygonArea);

  const valid = (points, i) => {
    if (points.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return 0;
    if (folded(points)) return 0;
    const area = polygonArea(points);
    // An inset can only take area away. One that hands area back is a sign the move went the
    // wrong way, and it is refused rather than allowed to undo the work of another pass.
    return area > original[i] * floor && area <= original[i] ? area : 0;
  };

  // Moves an edge as far as it was asked to go, or as far as the shape can afford.
  //
  // A shape wedged hard against a neighbour — a neck with a third of it under a fall of hair —
  // cannot clear the whole wedge and keep enough of itself to be worth drawing. Refusing the
  // move outright leaves the overlap exactly as it was, and the same move is refused again on
  // every later pass. Taking what it can afford leaves the shapes closer than asked but no
  // longer on top of each other, and the next pass picks up what is left.
  // What each edge has already given up. An edge that keeps buying a little clearance without
  // ever reaching the gap passes the test below on every pass and retreats again, and the
  // retreats add up: a head of hair in profile pulled a corner back six times the seam that
  // way, one pass at a time. No edge ever needs to retreat further than the depth it was
  // overlapping plus the gap, so that is all it gets.
  const spent = shapes.map((points) => new Array(points.length).fill(0));

  const commit = (i, edge, distance, other, allowance) => {
    const room = allowance - spent[i][edge];
    if (room <= MIN_MOVE) return "edge has spent its allowance";
    distance = Math.min(distance, room);
    if (!(distance > MIN_MOVE)) return `ask of ${distance.toFixed(2)}px is below MIN_MOVE`;
    const was = clearance(shapes[i], other);
    let best = null;
    let low = 0;
    let high = distance;
    for (let step = 0; step < 10; step++) {
      const mid = step === 0 ? high : (low + high) / 2;
      const next = insetEdge(shapes[i], edge, mid);
      if (valid(next, i)) {
        best = next;
        low = mid;
        if (step === 0) break;
      } else {
        high = mid;
      }
    }
    if (!best || low <= MIN_MOVE) return `area floor: cannot inset and keep ${(floor * 100).toFixed(0)}% of the shape`;
    // An edge is moved along its own normal, which is not always the direction the neighbour
    // lies in: on a corner-to-corner approach the shape can give up a slab of itself and end
    // up no further away than it started. The pair is then just as close on the next pass, the
    // same move is asked for again, and the shape grinds down to its area floor without ever
    // getting free — both lobes of hair in a test portrait came out at exactly the floor,
    // having lost more than half of themselves to a seam a twentieth of their width. So the
    // move has to show that it bought something, or it is given back.
    if (clearance(best, other) <= was + MIN_MOVE) return `moved ${low.toFixed(1)}px and bought no clearance`;
    shapes[i] = best;
    spent[i][edge] += low;
    return true;
  };

  // The same move, made on a corner instead of an edge, for an overlap an edge cannot reach.
  const tuck = (i, other) => {
    const points = shapes[i];
    const inside = ([px, py]) => {
      let hit = false;
      for (let a = 0, b = other.length - 1; a < other.length; b = a++) {
        const [xi, yi] = other[a];
        const [xj, yj] = other[b];
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
      }
      return hit;
    };
    const depthIn = (p) => {
      let least = Infinity;
      for (let a = 0; a < other.length; a++) {
        least = Math.min(least, pointToSegment(p, other[a], other[(a + 1) % other.length]));
      }
      return least;
    };

    // The corner furthest inside the neighbour is the one doing the damage.
    let pick = -1;
    let deepest = 0;
    for (let k = 0; k < points.length; k++) {
      if (!inside(points[k])) continue;
      const d = depthIn(points[k]);
      if (d > deepest) {
        deepest = d;
        pick = k;
      }
    }
    if (pick < 0) return "no corner of this shape sits inside the other";

    const was = clearance(points, other);
    let best = null;
    let low = 0;
    let high = deepest + gap;
    for (let step = 0; step < 10; step++) {
      const mid = step === 0 ? high : (low + high) / 2;
      const next = pullCorner(points, pick, mid);
      if (next && valid(next, i)) {
        best = next;
        low = mid;
        if (step === 0) break;
      } else high = mid;
    }
    if (!best || low <= MIN_MOVE) return `corner ${pick}: area floor leaves no room to pull it back`;
    if (clearance(best, other) <= was + MIN_MOVE)
      return `corner ${pick}: pulled ${low.toFixed(1)}px and bought no clearance`;
    shapes[i] = best;
    return true;
  };

  if (notes) notes.length = 0;
  for (let pass = 0; pass < passes; pass++) {
    let moved = false;
    let crowded = false;
    // What this pass could not do. Kept per pass and handed over once the loop ends, since
    // the loop breaks as soon as a pass changes nothing and never reaches a fixed last pass.
    const stuck = [];
    for (let i = 0; i < shapes.length; i++) {
      const others = shapes.map((points, index) => ({points, movable: true, index})).filter((o) => o.index !== i);
      for (const other of [...others, ...fixed.map((points) => ({points, movable: false, index: -1}))]) {
        const pieces = intersect(shapes[i], other.points);
        let wedge = [];
        for (const piece of pieces) if (polygonArea(piece[0]) > MIN_OVERLAP) wedge = wedge.concat(piece[0]);

        // Two shapes crossing are pushed apart by the depth the wedge reaches plus the gap; two
        // shapes merely standing too close, by whatever is missing from the gap. Both sides
        // giving half leaves the seam centred on the border they disagreed about, and a feature
        // never gives any, so the region beside it retreats the whole way.
        const share = other.movable ? 0.5 : 1;
        let mine = null;
        let theirs = null;
        const crossing = wedge.length > 0;
        if (wedge.length) {
          const a = shallowest(shapes[i], wedge)[0];
          const b = other.movable ? shallowest(other.points, wedge)[0] : null;
          mine = a && {edge: a.edge, distance: (a.depth + gap) * share};
          theirs = b && {edge: b.edge, distance: (b.depth + gap) * share};
        } else {
          const a = closest(shapes[i], other.points);
          if (!a || a.distance >= gap) continue;
          const want = (gap - a.distance) * share;
          mine = {edge: a.edge, edges: a.edges, distance: want};
          const b = other.movable ? closest(other.points, shapes[i]) : null;
          theirs = b && {edge: b.edge, edges: b.edges, distance: want};
        }
        crowded = true;
        // An edge standing too close to its neighbour may only ever give up the gap, and then
        // it stops: the allowance is there so a pair that cannot be parted does not grind the
        // shape away trying. An edge that is genuinely crossed gets no such cap. Two shapes
        // overlapping is the one thing this pass exists to prevent, and the cap meant for
        // near misses was stopping it — the same picture cleared on one machine and came back
        // with a hat and a hair crossing by 1766 square pixels on another, the two differing
        // only in how the segmenter rounded.
        const budget = (want) => want + gap;
        const why = [];
        // An edge first, since that is the move that keeps a straight side straight. A corner
        // only where the edge bought nothing, which is the overlap an edge cannot reach.
        const press = (which, option, against, label) => {
          // Every edge tied for nearest, in turn, keeping the first that buys clearance. Only
          // one of them faces the neighbour and `closest` cannot tell which — see its note —
          // so the choice is made by trying, with `commit`'s own test as the judge. A crossing
          // offers one edge, the one the wedge stands in front of, and that is not a guess.
          let got = "no edge the wedge stands in front of";
          for (const edge of option ? (option.edges ?? [option.edge]) : []) {
            got = commit(which, edge, option.distance, against, budget(option.distance));
            if (got === true) return true;
          }
          // Whatever the last edge tried said. A note is only ever written for a crossing, and a
          // crossing offers the single edge the wedge stands in front of, so there is only one
          // answer to report here — the tied-edge list above belongs to the other branch.
          const edgeSaid = got;
          if (crossing) {
            got = tuck(which, against);
            if (got === true) return true;
            why.push(`${label}: edge — ${edgeSaid}; corner — ${got}`);
            return false;
          }
          why.push(`${label}: ${edgeSaid}`);
          return false;
        };
        if (press(i, mine, other.points, `shape ${i}`)) moved = true;
        if (other.movable && press(other.index, theirs, shapes[i], `shape ${other.index}`)) moved = true;
        // Only a pair still crossing is worth a note, and only on the last pass, when it is
        // too late for another pass to clear it.
        if (crossing) {
          const pair = `${flatName(i)} x ${flatName(other.index, other.movable)}`;
          stuck.push(
            why.length
              ? `${pair} crossing. ${why.join("; ")}`
              : `${pair} crossing, still moving when the passes ran out`,
          );
        }
      }
    }
    if (notes) {
      notes.length = 0;
      notes.push(...stuck);
    }
    // Nothing left to pull apart, or nothing left that can be pulled apart without costing more
    // than the crowding does.
    if (!crowded || !moved) break;
  }

  return shapes;
}
