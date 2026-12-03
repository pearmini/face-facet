import {grow, maskToContours} from "./contour.js";

// Marching squares closes a ring by repeating its first point as its last, and nothing
// downstream wants that point: it is a corner that cannot be moved independently of another.
function openRing(ring) {
  const [fx, fy] = ring[0];
  const [lx, ly] = ring[ring.length - 1];
  return fx === lx && fy === ly ? ring.slice(0, -1) : ring;
}

function traceMask(mask, inset) {
  return maskToContours(grow(mask, -inset)).map((rings) => rings.map(openRing));
}

// Where the models stop and the geometry starts.
//
// Two of these come out of a neural network — the landmarker and the segmenter — and neither
// agrees with itself across machines: float16 inference on one backend is not float16 inference
// on another, which is why the segmenter's dtype is pinned. Everything below this line is plain
// arithmetic on plain numbers, and reproduces exactly anywhere.
//
// So the pipeline is cut here, and the public API is cut here with it: this is the last thing
// `traceFace` does, and what it hands back is what `facePieces` takes. `traceRegions` takes the
// last raster data there is — the masks, at the model's own resolution — and hands back nothing
// but numbers. What it returns can be written to a file, read back, and run through the rest of
// the pipeline to the same answer, which is what makes the drawing testable without the models
// or the photograph.
//
// Rings are left in the mask's own coordinates rather than lifted into image space. Marching
// squares puts them on the mask grid, so they are whole and half numbers — `123,45.5` rather
// than `181.3421875,67.08203125` — which is a third of the bytes written down and loses nothing,
// because the scaling that lifts them is one multiplication the next stage does either way.
export function traceRegions(regions, {width, height, inset = 0} = {}) {
  const traced = [];
  for (const [name, region] of Object.entries(regions)) {
    switch (region.type) {
      case "circle": {
        traced.push({name, type: "circle", cx: region.cx, cy: region.cy, radius: region.radius});
        break;
      }
      case "triangle":
      case "polygon": {
        traced.push({name, type: region.type, points: region.points});
        break;
      }
      case "ellipse": {
        traced.push({
          name,
          type: "ellipse",
          ...(region.hollow ? {hollow: true} : null),
          mask: {width: region.mask.width, height: region.mask.height},
          rings: traceMask(region.mask, 0),
        });
        break;
      }
      case "contour": {
        // Traced twice at two insets, because the pulled-in outline is what gets drawn while the
        // outline as traced is what the dev page shows against it. Only when there is an inset:
        // at nought the two are the same tracing, and writing it down twice would say so twice.
        traced.push({
          name,
          type: "contour",
          mask: {width: region.mask.width, height: region.mask.height},
          rings: traceMask(region.mask, 0),
          ...(inset ? {pulled: traceMask(region.mask, inset)} : null),
        });
        break;
      }
    }
  }
  // `inset` is recorded rather than offered as a choice later: it is counted in mask pixels, so
  // once the masks are gone there is no way to honour a different one.
  return {width, height, inset, regions: traced};
}
