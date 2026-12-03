import earcut from "earcut";
import {overlapArea, polygonArea, ringsArea} from "./polygon.js";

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
function convexity(points) {
  const hull = polygonArea(convexHull(points));
  return hull > 0 ? Math.min(1, polygonArea(points) / hull) : 1;
}

// How much of a lobe may be hole before merging refuses to build it. A merge is refused only
// when both figures are exceeded, and each answers a different objection: `hole` is the
// absolute floor, below which the ground covered could not have been drawn as a shape anyway,
// and HOLLOW is the share, which is what tells a face from a gap between curls. The two holes are
// nothing alike in proportion even where they are comparable in size — the reported face took
// 36% of the lobe that wrapped it, while the largest hole in any fixture, a gap in
// `portraitCurls`'s hair at 5966px2, takes far less of its own. Measured by sweeping: at a
// share of 0.15 and above no fixture changes at all, and at 0.30 the hair starts crossing the
// face again. A quarter sits in the middle of that and leaves the reported case with no
// separation trouble left.
const HOLLOW = 0.25;

// Whether a lobe's convex hull takes in more of a hole than may be filled in. Measured on the
// hull rather than the ring because the ring is honest already — earcut cut round the hole — and
// it is the cover drawn inside the hull that lands on the face.
function swallows(points, keepOut, hole) {
  const outline = convexHull(points);
  if (outline.length < 3) return false;
  const room = polygonArea(points) * HOLLOW;
  let taken = 0;
  for (const ring of keepOut) {
    taken += overlapArea(outline, [ring]);
    if (taken > hole && taken > room) return true;
  }
  return false;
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
export function decompose(rings, {solidity = 0.9, hole = 0} = {}) {
  // A region already solid enough is left whole. Without this it is cut up and grown back
  // anyway, and the greedy merge can strand a crumb it cannot reabsorb without dipping under
  // the threshold on the way — a pair of shoulders at 0.76 came back as 3% and 97%.
  //
  // Measured against the area the rings actually enclose, so a region wrapped round another
  // counts as the hollow shape it is and still gets split. That measurement was hole-aware and
  // the return was not: it hands back the outer ring, which fills every hole in. The test and
  // the answer disagreed, and a head of long hair is where that shows. Hair down both sides
  // closing under the chin makes the face a hole, and a head of hair's outer silhouette is
  // nearly convex — so the hollow shape passed the solidity test on its net area and was then
  // returned as the solid one. Reported at 720x720: outer 169432, face-shaped hole 42989, net
  // 126443 against a hull of 175318, which clears 0.65 by eleven percent. The hair came back as
  // one lobe covering the face, was drawn as a single five-point polygon and cut into two
  // pieces.
  //
  // So the early-out may only be taken when there is no hole worth keeping. `hole` is the most
  // total area it may fill in, and the caller passes `speck`, the floor under which a shape is
  // not drawn at all. That figure is a compromise and not a bound: filling a hole does not cost
  // the hole's own area, it changes the lobe's convexity and so the whole decomposition after
  // it. A reported coat had a hole of 1038px2 against a floor of 1036.8 — caught by a fifth of
  // a thousandth of the picture — and filling it had moved 4599px2 of coat onto the neck, four
  // times the hole itself. Lower the floor and more is caught; it sits here because every hole
  // in every fixture is either far below it (348px2 at the largest) or far above, so this is
  // the widest setting that catches the reported pictures without redrawing settled ones.
  // Nothing is tolerated by default, because tolerating it silently was the bug.
  const filled = polygonArea(rings[0]) - ringsArea(rings);
  if (filled <= hole && ringsArea(rings) >= polygonArea(convexHull(rings[0])) * solidity) {
    return [rings[0]];
  }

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

  // The holes worth keeping out of, kept for the merge below. A lobe is drawn by covering it
  // with a handful of corners, and that cover lies inside the lobe's convex hull — so a lobe
  // whose hull swallows a hole is one that will be drawn over the hole however few corners it
  // is given. Merging has to refuse those, and convexity alone does not: a fall of hair down
  // both sides of a face closes under the chin and the horseshoe left behind scores 0.688,
  // comfortably clear of the bar, so the merge built it and the hair was drawn across the face.
  // Only the holes over the floor on their own. The early-out above weighs a region's holes
  // together and this weighs them one at a time, which is a difference worth naming: a region
  // with several holes each just under the floor is let through here and would not be let
  // through there. Taking every hole instead, so that the two agree, was tried and is not
  // worth it — `portraitCurls` has a handful of small ones, a merged lobe's hull overlaps most
  // of their boxes, and the arithmetic went from 443ms to 1094ms for an answer that did not
  // change on any picture. The holes that matter here are the ones a lobe could be drawn
  // across, and those are not the small ones.
  const keepOut = rings.slice(1).filter((ring) => polygonArea(ring) > hole);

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
    const able = [];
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
      const points = ringPoints(joined, vertices);
      const score = convexity(points);
      if (score < solidity) continue;
      able.push({a, b, joined, score, points});
    }
    // Dissolve the edge that leaves the roundest piece, so lobes grow evenly — and where a
    // region has a hole, the roundest piece that is not mostly hole.
    //
    // Asked in this order rather than as one more filter in the loop above. Only the winner's
    // answer is ever used, and clipping a hull against a hole is the expensive part of this
    // file: tested on every candidate it doubled the arithmetic on any picture with a hole
    // (`portraitCurls` 207ms to 443ms, and a box filter only brought that to 389ms), while in
    // score order it is one or two candidates a pass instead of ninety.
    able.sort((x, y) => y.score - x.score);
    let best = null;
    for (const option of able) {
      if (keepOut.length && swallows(option.points, keepOut, hole)) continue;
      best = option;
      break;
    }
    if (!best) break;
    pieces = pieces.filter((_, i) => i !== best.a && i !== best.b).concat([best.joined]);
  }

  return pieces.map((ring) => ringPoints(ring, vertices)).filter((points) => polygonArea(points) > 0);
}
