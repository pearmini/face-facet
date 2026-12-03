import {facePieces, traceFace} from "../../src/index.js";
import {replayPanels} from "./replay.js";
import splitLens from "../fixtures/reportSplitLens.outline.json";
import sliverLens from "../fixtures/reportSliverLens.outline.json";
import missingLens from "../fixtures/reportMissingLens.outline.json";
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
    const traced = await traceFace(image, options);
    const {width, height, outlines} = traced;
    const {landmarks, segmentation} = traced.debug;
    // No face is a case the page handles rather than an error: the Save button looks for
    // `outlines` and says so. Without this the replay below would throw on a null instead.
    if (!outlines) {
      run.result = {width, height, outlines: null};
      return compare([image]);
    }
    const {pieces, notes, stages} = facePieces(outlines, options);
    const {shapes, lobes, placements, contours} = stages;
    // Kept on the case so the Save button can write a fixture without running the models a
    // second time: they are the slow part, and the result is already here.
    run.result = {width, height, shapes, lobes, placements, pieces, contours, outlines, landmarks, notes};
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
        renderShapes(pieces, {width, height, pad: room}),
        // The same pieces drawn by hand rather than by ruler.
        renderRough(pieces, {width, height, pad: room}),
        // And as paint, where a wet edge dries wobbly and two washes deepen where they meet.
        renderWatercolor(pieces, {width, height, pad: room}),
        renderReport({width, height, shapes, placements, pieces, notes}),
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

// Three cases with no photograph behind them.
//
// They came from the "Looks off?" table rather than from a picture in test/images: each is
// somebody's traced outlines, sent with a complaint, one of them reading in full "three
// circles". All three were the same bug — the pipeline had no idea that a pair of glasses has
// two lenses — and they are here, beside the portraits, because that is where a case gets
// looked at. The live reports are still their own category; these are the three that were
// fixed, kept so they cannot break again quietly.
//
// Nothing below the tracing step touches a model or an image, so replaying the outlines draws
// exactly the picture that was complained about, in the same panels as a portrait, with the
// photograph panel standing empty because a report never sent one.
function reportCase(outline, was) {
  // Said in the past tense on purpose. The panels show what the pipeline draws now, which is a
  // pair of glasses; the line above them is what it used to draw, which is why the case is here.
  const run = async () =>
    replayPanels(outline, {options: outline.options ?? {}, note: `Was: ${was}`, measured: outline.report});
  // There is no fixture to write: this case IS one, and Save would only overwrite it with
  // itself, losing the `report` field on the way.
  run.savable = false;
  return run;
}

// Hair across a lens cut its blob in two, and each half was fitted its own ellipse — a small
// circle and a medium one where one lens belongs. The note said "three circles".
export const reportSplitLens = reportCase(
  splitLens,
  "Hair cut the left lens in two and each half was fitted its own ellipse: three circles, which is what the report said.",
);

// A tilted head, where a sliver of hair 31px wide and 130px tall traced as its own blob and was
// drawn as a flat ellipse slicing across the good lens beside it.
export const reportSliverLens = reportCase(
  sliverLens,
  "A sliver of hair 31px wide traced as its own blob and was drawn as a third lens, flattened across the real one.",
);

// A turned head: the far lens came out too thin to survive the opening that takes the temples
// off, so that eye got nothing and the face wore one lens.
export const reportMissingLens = reportCase(
  missingLens,
  "A turned head: the far lens was too thin to survive the opening and was lost, leaving one lens and a bare iris.",
);
