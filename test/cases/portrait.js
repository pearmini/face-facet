import {facet} from "../../src/index.js";
import {
  renderShapes,
  renderRough,
  renderWatercolor,
  renderSegmentation,
  renderReport,
  loadImage,
  compare,
} from "../render.js";

function facetCase(file, options) {
  const run = async () => {
    const image = await loadImage(`./images/${file}`);
    const {width, height, shapes, lobes, placements, triangles, contours, outlines, segmentation, landmarks, notes} =
      await facet(image, options);
    // Kept on the case so the Save button can write a fixture without running the models a
    // second time: they are the slow part, and the result is already here.
    run.result = {width, height, shapes, lobes, placements, triangles, contours, outlines, landmarks, notes};
    const trace = {width, height, filled: false};
    // The drawn panels run their shapes to the edge, so they get room around the picture.
    const room = Math.round(Math.min(width, height) * 0.05);
    return compare(
      [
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
        renderReport({width, height, shapes, placements, triangles, notes}),
      ],
      {rows: [6, 3, 1]},
    );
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

// Short curly hair and no accessories, so the hair is the whole silhouette.
export const portraitCurls = facetCase("curls.png");

// A beanie over long hair: hat and hair both run off the bottom of the frame.
export const portraitWoolhat = facetCase("woolhat.png");

// A full beard, which the segmenter has no label for and reads as skin or hair.
export const portraitBeard = facetCase("beard.png");

// A beanie, round glasses and a high collar at once, with the head turned away.
export const portraitFleece = facetCase("fleece.png");

// A veil billowing over the head and hands holding a cup: the only case with a hat region
// that is nothing like a hat, and the only one where something crosses the face.
export const portraitVeil = facetCase("veil.png");

// Two people in one frame, which is the only case with more than one face. The second face's
// regions carry a `#2` suffix — `nose#2`, `leftIris#2` — so it is also the only case that
// exercises those names end to end, from the landmarker through tracing to the palette.
export const portraitPair = facetCase("pair.jpg");
