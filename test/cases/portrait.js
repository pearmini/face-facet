import {randomLcg} from "d3-random";
import {facet} from "../../src/index.js";
import {renderShapes, renderRough, renderWatercolor, renderSegmentation, loadImage, compare} from "../render.js";

function facetCase(file, options) {
  const run = async () => {
    const image = await loadImage(`./images/${file}`);
    const {width, height, shapes, lobes, placements, triangles, contours, segmentation} = await facet(image, options);
    const trace = {width, height, random: randomLcg(42), filled: false};
    return compare([
      image,
      renderSegmentation(segmentation),
      renderShapes(contours, {...trace, strokeWidth: 4}),
      renderShapes(lobes, {...trace, strokeWidth: 4}),
      // Where each shape stood before it gave way to its neighbours, beside where it ended up.
      renderShapes(placements, {...trace, strokeWidth: 4}),
      renderShapes(shapes, trace),
      renderShapes(triangles, {width, height, random: randomLcg(42)}),
      // The same pieces drawn by hand rather than by ruler.
      renderRough(triangles, {width, height, random: randomLcg(42)}),
      // And as paint, where a wet edge dries wobbly and two washes deepen where they meet.
      renderWatercolor(triangles, {width, height, random: randomLcg(42)}),
    ]);
  };
  // Named so a script driving the page can load the same photo the case does.
  run.file = file;
  run.options = options;
  return run;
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
