import {randomLcg} from "d3-random";
import {facet} from "../../src/index.js";
import {polygonArea} from "../../src/polygon.js";
import {convexity} from "../../src/decompose.js";
import {renderShapes, renderSegmentation, loadImage, compare, report} from "../render.js";

function facetCase(file, options) {
  return async () => {
    const image = await loadImage(`./images/${file}`);
    const {width, height, shapes, lobes, contours, segmentation} = await facet(image, options);
    const trace = {width, height, random: randomLcg(42), filled: false};
    const panels = compare([
      image,
      renderSegmentation(segmentation),
      renderShapes(contours, {...trace, strokeWidth: 4}),
      renderShapes(lobes, {...trace, strokeWidth: 4}),
      renderShapes(shapes, trace),
      renderShapes(shapes, {width, height, random: randomLcg(42)}),
    ]);

    // How thin a piece is: a spike scores near zero, a round shape above a half.
    const fatness = (ring) => {
      let perimeter = 0;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        perimeter += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
      return perimeter ? (4 * Math.PI * polygonArea(ring)) / (perimeter * perimeter) : 0;
    };

    const rows = [];
    for (const c of contours) {
      if (!c.points) continue;
      const mine = lobes.filter((l) => l.region === c.region);
      const total = mine.reduce((n, l) => n + polygonArea(l.points), 0) || 1;
      const thin = mine.filter((l) => fatness(l.points) < 0.15);
      rows.push({
        region: c.region,
        convexity: convexity(c.points).toFixed(2),
        lobes: mine.length,
        shares: mine.map((l) => `${Math.round((100 * polygonArea(l.points)) / total)}%`).join(" "),
        fatness: mine.map((l) => fatness(l.points).toFixed(2)).join(" "),
        thin: thin.length ? `${thin.length}` : "-",
        drawn: shapes.filter((s) => s.region === c.region && !s.feature).map((s) => s.points.length).join("+") || "-",
      });
    }
    return report(panels, rows, `segmenter found: ${segmentation.map((s) => s.label).join(", ")}`);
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
