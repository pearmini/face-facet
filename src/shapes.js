import {fitEllipse} from "./ellipse.js";
import {grow, maskToContours} from "./contour.js";
import {overlapArea, polygonArea} from "./polygon.js";
import {simplifyTo} from "./simplify.js";

function openRing(ring) {
  const [fx, fy] = ring[0];
  const [lx, ly] = ring[ring.length - 1];
  return fx === lx && fy === ly ? ring.slice(0, -1) : ring;
}

// The mask comes back at the model's own resolution, so its contours are lifted into image
// space before anything is fitted to them: a rotated ellipse cannot be scaled after the fact.
function contoursInImageSpace(mask, width, height, inset = 0) {
  const sx = width / mask.width;
  const sy = height / mask.height;
  return maskToContours(grow(mask, -inset)).map((ring) => openRing(ring).map(([x, y]) => [x * sx, y * sy]));
}

// A feature as a polygon, so the regions can be measured against it.
function featureOutline(shape) {
  if (shape.type === "polygon") return shape.points;
  const steps = 24;
  const rx = shape.type === "circle" ? shape.radius : shape.rx;
  const ry = shape.type === "circle" ? shape.radius : shape.ry;
  const rotate = shape.rotate ?? 0;
  const cos = Math.cos(rotate);
  const sin = Math.sin(rotate);
  return Array.from({length: steps}, (_, i) => {
    const a = (2 * Math.PI * i) / steps;
    const x = rx * Math.cos(a);
    const y = ry * Math.sin(a);
    return [shape.cx + x * cos - y * sin, shape.cy + x * sin + y * cos];
  });
}

// The fewest points this ring can be drawn with while still keeping off everything already
// placed.
//
// The masks behind these regions are disjoint, so an overlap is only ever something
// simplification introduced, and every point added moves the outline back towards a boundary
// that cannot overlap. The count therefore starts at a triangle and climbs until the shape
// fits, which spends points only where a conflict actually demands them.
function fewestPoints(ring, placed, {floor, ceiling, tolerance}) {
  let fallback = null;
  for (let count = floor; count <= ceiling; count++) {
    const candidate = simplifyTo(ring, count);
    if (candidate.length < 3) continue;
    // Douglas-Peucker drops points in jumps, so asking for one more often returns the same
    // ring; there is nothing to retest when it does.
    if (fallback && candidate.length === fallback.length) continue;
    fallback = candidate;
    if (overlapArea(candidate, placed) <= polygonArea(candidate) * tolerance) return candidate;
  }
  return fallback;
}

// floor and ceiling bound how few and how many points a region may be drawn with. tolerance is
// the share of its own area a region may overlap before that counts as a collision.
//
// inset pulls every region edge in by that many mask pixels before it is traced.
export function faceShapes(regions, {width, height, floor = 3, ceiling = 24, tolerance = 0.005, inset = 0} = {}) {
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
        const [ring] = contoursInImageSpace(region.mask, width, height);
        if (!ring || ring.length < 3) break;
        contours.push({type: "polygon", region: name, points: ring});
        const ellipse = fitEllipse(ring);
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

  const parts = [];
  for (const [name, region] of Object.entries(regions)) {
    if (region.type !== "contour") continue;
    const traced = contoursInImageSpace(region.mask, width, height);
    for (const ring of traced) {
      if (ring.length >= 3) contours.push({type: "polygon", region: name, points: ring});
    }
    const rings = inset ? contoursInImageSpace(region.mask, width, height, inset) : traced;
    for (const ring of rings) {
      if (ring.length >= 3) parts.push({name, ring, area: polygonArea(ring)});
    }
  }

  // Smallest first. Whoever goes first keeps the simplest shape and everyone after pays for it,
  // so the small regions are the ones to protect: fifteen points on a collar reads as fussy,
  // while the same fifteen are lost on a head of hair. It also leaves the largest region last,
  // with the most room to hide whatever error has accumulated by then.
  parts.sort((a, b) => a.area - b.area);

  for (const part of parts) {
    const polygon = fewestPoints(part.ring, placed, {floor, ceiling, tolerance});
    if (!polygon || polygon.length < 3) continue;
    placed.push(polygon);
    outlines.push({type: "polygon", region: part.name, feature: false, points: polygon});
  }

  // Painted largest first, so the small shapes sit on top of the big ones behind them.
  outlines.reverse();

  const landmarkFeatures = features.filter((shape) => shape.type !== "ellipse");
  return {
    shapes: [...outlines, ...features],
    contours: [...contours, ...landmarkFeatures],
  };
}
