import {fitEllipse} from "./ellipse.js";
import {grow, maskToContours} from "./contour.js";
import {bestSplit, fitPrimitive, maskPoints, shrinkToClear} from "./primitives.js";

// Regions are drawn from the outside in, so the features land on top of what surrounds them.
// A hat covers hair rather than the other way round. Earlier shapes also win the room they
// stand on, since a later one gives way when the two would collide.
const PAINT_ORDER = ["cloth", "neck", "hair", "hat"];

function openRing(ring) {
  const [fx, fy] = ring[0];
  const [lx, ly] = ring[ring.length - 1];
  return fx === lx && fy === ly ? ring.slice(0, -1) : ring;
}

function contoursInImageSpace(mask, width, height, inset = 0) {
  const sx = width / mask.width;
  const sy = height / mask.height;
  return maskToContours(grow(mask, -inset)).map((ring) => openRing(ring).map(([x, y]) => [x * sx, y * sy]));
}

function paintRank(name) {
  const i = PAINT_ORDER.indexOf(name);
  return i < 0 ? PAINT_ORDER.length : i;
}

// Covers a region with as few primitives as it can. It starts with one shape over the whole
// region and then, repeatedly, takes whichever piece is the poorest likeness and splits just
// that one in two — so the count climbs one at a time and stops as soon as every piece is good
// enough. A neck settles at one triangle, a hat at a body and a point, a sprawl of hair at
// several. Splitting a piece is kept only if both halves beat it, which is what stops a region
// being carved up for nothing.
function cover(points, weight, {accuracy, budget}) {
  const region = points.length * weight;
  const pieces = [{points, fit: fitPrimitive(points, weight), stuck: false}];
  const total = () => pieces.reduce((sum, piece) => sum + piece.fit.error, 0);

  while (pieces.length < budget && total() > region * accuracy) {
    let worst = -1;
    let error = 0;
    for (let i = 0; i < pieces.length; i++) {
      if (!pieces[i].stuck && pieces[i].fit.error > error) {
        error = pieces[i].fit.error;
        worst = i;
      }
    }
    if (worst < 0) break;
    const halves = bestSplit(pieces[worst].points, weight);
    if (!halves) {
      pieces[worst].stuck = true;
      continue;
    }
    const split = halves.map((half) => ({points: half, fit: fitPrimitive(half, weight), stuck: false}));
    // Keep the split only where the two together are a closer likeness than the one they replace.
    if (split[0].fit.error + split[1].fit.error >= pieces[worst].fit.error) {
      pieces[worst].stuck = true;
      continue;
    }
    pieces.splice(worst, 1, ...split);
  }
  return pieces.map((piece) => piece.fit);
}

// accuracy is how much of a region a single primitive may disagree with — missing it or
// spilling past it — before the region is split and covered by more than one. Lower values buy
// a closer likeness with more shapes. budget caps how many any one region may use.
//
// inset pulls every region edge in by that many mask pixels before it is measured.
//
// sample is the pixel stride the masks are read at; larger is coarser and quicker.
export function faceShapes(
  regions,
  {width, height, accuracy = 0.22, budget = 6, inset = 0, sample = 3} = {},
) {
  const features = [];
  const shapes = [];
  const contours = [];
  // Everything already down, which later shapes have to keep off.
  const placed = [];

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

  // The features claim their ground first, so the regions around them give way.
  for (const shape of features) {
    if (shape.type === "polygon") placed.push(shape.points);
  }

  const contourRegions = Object.entries(regions)
    .filter(([, region]) => region.type === "contour")
    .sort((a, b) => paintRank(a[0]) - paintRank(b[0]));

  for (const [name, region] of contourRegions) {
    for (const ring of contoursInImageSpace(region.mask, width, height)) {
      if (ring.length >= 3) contours.push({type: "polygon", region: name, points: ring});
    }
    const {points, weight} = maskPoints(inset ? grow(region.mask, -inset) : region.mask, width, height, sample);
    if (points.length < 8) continue;
    for (const part of cover(points, weight, {accuracy, budget})) {
      const clear = shrinkToClear(part.points, placed);
      if (!clear) continue;
      placed.push(clear);
      shapes.push({type: "polygon", shape: part.type, region: name, feature: false, points: clear});
    }
  }

  // shapes are the drawable geometry, contours the boundaries marching squares traced, kept so
  // the primitives can be seen against what they stand for.
  const landmarkFeatures = features.filter((shape) => shape.type !== "ellipse");
  return {
    shapes: [...shapes, ...features],
    contours: [...contours, ...landmarkFeatures],
  };
}
