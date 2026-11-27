import {scaleOrdinal} from "d3-scale";
import {facet} from "../../src/index.js";
import {
  renderShapes,
  renderRough,
  renderWatercolor,
  renderSegmentation,
  schemeMondrian,
  LINEN,
  loadImage,
  compare,
} from "../render.js";

function facetCase(file, options) {
  const run = async () => {
    const image = await loadImage(`./images/${file}`);
    const {width, height, shapes, lobes, placements, triangles, contours, segmentation} = await facet(image, options);
    const trace = {width, height, filled: false};
    // The drawn panels run their shapes to the edge, so they get room around the picture.
    const room = Math.round(Math.min(width, height) * 0.05);
    return compare([
      image,
      renderSegmentation(segmentation),
      renderShapes(contours, {...trace, strokeWidth: 4}),
      renderShapes(lobes, {...trace, strokeWidth: 4}),
      // Where each shape stood before it gave way to its neighbours, beside where it ended up.
      renderShapes(placements, {...trace, strokeWidth: 4}),
      renderShapes(shapes, trace),
      renderShapes(triangles, {width, height, pad: room}),
      // The same pieces drawn by hand rather than by ruler.
      renderRough(triangles, {width, height, pad: room}),
      // And as paint, where a wet edge dries wobbly and two washes deepen where they meet.
      renderWatercolor(triangles, {width, height, pad: room}),
      // And in De Stijl: the same three primaries, white and black, inside heavy black rules.
      renderShapes(triangles, {
        width,
        height,
        scheme: scaleOrdinal(schemeMondrian),
        background: LINEN,
        outline: "#141414",
        strokeWidth: 7,
        pad: room,
      }),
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
