import {fitEllipse} from "./ellipse.js";
import {grow, maskToContours} from "./contour.js";
import {clipToClear, differenceArea, openRing, ringsArea} from "./polygon.js";
import {simplifyTo} from "./simplify.js";

// The mask comes back at the model's own resolution, so its contours are lifted into image
// space before anything is fitted to them: a rotated ellipse cannot be scaled after the fact.
function contoursInImageSpace(mask, width, height, inset = 0) {
  const sx = width / mask.width;
  const sy = height / mask.height;
  return maskToContours(grow(mask, -inset)).map((rings) =>
    rings.map((ring) => openRing(ring).map(([x, y]) => [x * sx, y * sy])),
  );
}

// A feature as a polygon, so the regions can be measured against it.
function featureOutline(shape) {
  if (shape.type === "polygon") return [shape.points];
  const steps = 24;
  const rx = shape.type === "circle" ? shape.radius : shape.rx;
  const ry = shape.type === "circle" ? shape.radius : shape.ry;
  const rotate = shape.rotate ?? 0;
  const cos = Math.cos(rotate);
  const sin = Math.sin(rotate);
  return [
    Array.from({length: steps}, (_, i) => {
      const a = (2 * Math.PI * i) / steps;
      const x = rx * Math.cos(a);
      const y = ry * Math.sin(a);
      return [shape.cx + x * cos - y * sin, shape.cy + x * sin + y * cos];
    }),
  ];
}

// The outline that best resembles a region, judged on its own and with no regard for its
// neighbours. More points always resemble a region more closely, so the fewest is rarely the
// best of them — one more often recovers a whole corner. Each candidate is scored on the area
// it gives up plus a charge per point, and the cheapest wins, so a point is added when it
// earns its keep.
//
// Overlap is left for afterwards. Chasing it here does not work: a shape can only add points,
// which cannot recover ground an earlier shape already spilled into, and a region squeezed
// that way collapses rather than giving up a sliver.
// At a given budget Douglas-Peucker sometimes returns two points rather than three, which is
// no longer a ring. Asking for one more is enough to recover it — and it matters most for a
// hole, where dropping the ring silently closes the shape over the gap.
function simplifyRing(ring, count) {
  for (let n = count; n <= count + 3; n++) {
    const out = simplifyTo(ring, n);
    if (out.length >= 3) return out;
  }
  return null;
}

function bestOutline(rings, {floor, ceiling, pointCost}) {
  const area = ringsArea(rings);
  if (!area) return null;
  let best = null;
  let last = -1;
  for (let count = floor; count <= ceiling; count++) {
    // Holes are simplified alongside the outline, on the same budget, so a region that wraps
    // round another keeps the opening rather than closing over it.
    const candidate = rings.map((ring) => simplifyRing(ring, count));
    // The outline has to survive; a hole that cannot be drawn at all is simply left out.
    if (!candidate[0]) continue;
    const kept = candidate.filter(Boolean);
    const points = kept.reduce((n, ring) => n + ring.length, 0);
    // Douglas-Peucker drops points in jumps, so asking for one more often returns the same
    // rings; there is nothing to rescore when it does.
    if (points === last) continue;
    last = points;
    // Once the charge for this many points alone exceeds the best score so far, nothing
    // further can win however well it fits.
    if (best && pointCost * points >= best.score) break;
    const score = differenceArea(kept, rings) / area + pointCost * points;
    if (!best || score < best.score) best = {rings: kept, score};
  }
  return best?.rings ?? null;
}

// floor and ceiling are the fewest and most points a region may be drawn with. Every region is
// first given the outline that best resembles it within that range, and only then are the
// shapes pulled apart, since likeness is the thing worth protecting and overlap can be cleared
// afterwards. inset pulls every region edge in before it is traced, for real space between the
// shapes rather than the stroke the renderer draws between them.
//
// pointCost is what one point is worth in fidelity: the share of a region's area an extra point
// has to recover to be worth adding. Raise it for plainer shapes, lower it for truer ones.
//
// inset pulls every region edge in by that many mask pixels before it is traced.
export function faceShapes(regions, {width, height, floor = 3, ceiling = 5, pointCost = 0.01, inset = 0} = {}) {
  const features = [];
  const outlines = [];
  const contours = [];
  // Everything already down, which each new shape has to keep clear of.
  const placed = [];

  // The features go first: they are the smallest and they carry the likeness, so they keep
  // their shape and the regions around them give way.
  for (const [name, region] of Object.entries(regions)) {
    switch (region.type) {
      case "circle": {
        features.push({type: "circle", region: name, feature: true, cx: region.cx, cy: region.cy, radius: region.radius});
        break;
      }
      case "triangle": {
        features.push({type: "polygon", region: name, feature: true, points: region.points});
        break;
      }
      case "ellipse": {
        const [rings] = contoursInImageSpace(region.mask, width, height);
        if (!rings || rings[0].length < 3) break;
        contours.push({type: "polygon", region: name, points: rings[0]});
        const ellipse = fitEllipse(rings[0]);
        features.push({
          type: "ellipse",
          region: name,
          feature: true,
          cx: ellipse.cx,
          cy: ellipse.cy,
          rx: ellipse.rx * 0.8,
          ry: ellipse.ry * 0.8,
          rotate: ellipse.rotate,
        });
        break;
      }
    }
  }
  for (const shape of features) placed.push(featureOutline(shape));

  // Regions that are not drawn but still hold their ground go down before anything else, so
  // everything after is cut around them.
  for (const [, region] of Object.entries(regions)) {
    if (region.type !== "obstacle") continue;
    for (const rings of contoursInImageSpace(region.mask, width, height)) {
      const outline = bestOutline(rings, {floor, ceiling, pointCost});
      if (outline) placed.push(outline);
    }
  }

  const parts = [];
  for (const [name, region] of Object.entries(regions)) {
    if (region.type !== "contour") continue;
    const traced = contoursInImageSpace(region.mask, width, height);
    for (const rings of traced) {
      const [points, ...holes] = rings;
      if (points.length >= 3) contours.push({type: "polygon", region: name, points, holes});
    }
    const pulled = inset ? contoursInImageSpace(region.mask, width, height, inset) : traced;
    for (const rings of pulled) {
      if (rings[0].length >= 3) parts.push({name, rings, area: ringsArea(rings)});
    }
  }

  // Largest first. Whoever goes first keeps its shape whole and the rest are cut around it, so
  // the big regions that carry the portrait win the ground they contest. Ordering the other way
  // left the hair — the largest and most telling shape here — placed last and clipped down to
  // 41% of itself by the spill off a neck and a collar that had gone before it.
  parts.sort((a, b) => b.area - a.area);

  // Every region takes the outline that suits it best, neighbours notwithstanding.
  for (const part of parts) {
    part.outline = bestOutline(part.rings, {floor, ceiling, pointCost});
  }

  // Then they are separated: whatever strays onto a shape already settled is cut away. The
  // shapes are left meeting exactly, because what reads as a gap between them is the stroke
  // the renderer lays along their edges, not anything the geometry has to give up.
  for (const part of parts) {
    if (!part.outline) continue;
    // Cutting can leave a region in more than one piece, and each is drawn.
    for (const piece of clipToClear(part.outline, placed)) {
      placed.push(piece);
      const [points, ...holes] = piece;
      if (points.length < 3) continue;
      outlines.push({type: "polygon", region: part.name, feature: false, points, holes});
    }
  }

  // No reordering for painting: the shapes have been cut clear of one another, so none covers
  // another and they are left in the order they were placed, largest first.

  const landmarkFeatures = features.filter((shape) => shape.type !== "ellipse");
  return {
    shapes: [...outlines, ...features],
    contours: [...contours, ...landmarkFeatures],
  };
}
