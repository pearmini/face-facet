import {randomLcg} from "d3-random";
import {facet} from "../../src/index.js";
import {ringsArea} from "../../src/polygon.js";
import {renderShapes, renderSegmentation, loadImage, compare, report} from "../render.js";

function facetCase(file, options) {
  return async () => {
    const image = await loadImage(`./images/${file}`);
    const {width, height, shapes, contours, segmentation} = await facet(image, options);
    const trace = {width, height, random: randomLcg(42), filled: false};
    const panels = compare([
      image,
      renderSegmentation(segmentation),
      renderShapes(contours, {...trace, strokeWidth: 4}),
      renderShapes(shapes, trace),
      renderShapes(shapes, {width, height, random: randomLcg(42)}),
    ]);

    // What each region came in as against what it went out as, so a region that loses a side
    // or vanishes outright can be told apart from one the segmenter never found.
    const rows = [];
    const traced = new Map();
    for (const c of contours) {
      // contours also carries the landmark features, and a circle has no ring to measure.
      if (!c.points) continue;
      const entry = traced.get(c.region) ?? {parts: 0, area: 0};
      entry.parts++;
      entry.area += ringsArea([c.points, ...(c.holes ?? [])]);
      traced.set(c.region, entry);
    }
    for (const [region, {parts, area}] of traced) {
      const drawn = shapes.filter((s) => s.region === region && !s.feature);
      const kept = drawn.reduce((n, s) => n + ringsArea([s.points, ...(s.holes ?? [])]), 0);
      rows.push({
        region,
        traced: parts,
        drawn: drawn.length,
        points: drawn.map((s) => s.points.length).join("+") || "-",
        kept: area ? `${Math.round((100 * kept) / area)}%` : "-",
      });
    }
    const labels = segmentation.map((s) => s.label).join(", ");
    return report(panels, rows, `segmenter found: ${labels}`);
  };
}

export const portraitMan = facetCase("portrait.jpg");

// A knit hat, which is the only case that exercises the hat region.
export const portraitBeanie = facetCase("beanie.jpg");

// Glasses, and a face tilted steeply back: a hard pose for the landmarker.
export const portraitGlasses = facetCase("glasses.jpg");

// Long hair falling past the shoulders, the largest hair region of the set.
export const portraitLongHair = facetCase("longhair.jpg");

// A full side profile, where one ear is square on and the other is hidden.
export const portraitProfile = facetCase("profile.jpg");
