import {facePieces, traceFace} from "../../src/index.js";
import {replayPanels} from "./replay.js";
import splitLens from "../fixtures/reportSplitLens.outline.json";
import sliverLens from "../fixtures/reportSliverLens.outline.json";
import missingLens from "../fixtures/reportMissingLens.outline.json";
import weldedHair from "../fixtures/reportWeldedHair.outline.json";
import hairOverFace from "../fixtures/reportHairOverFace.outline.json";
import coatOverNeck from "../fixtures/reportCoatOverNeck.outline.json";
import {
  renderShapes,
  renderRough,
  renderWatercolor,
  renderSegmentation,
  renderReport,
  loadImage,
  compare,
} from "../render.js";

// Whether to run the models at all, from the address: `?name=portraitMan&trace=1`.
//
// Read once, when the page loads, so switching cases from the menu stays in one mode rather
// than changing behaviour halfway through a session. index.html carries the parameter through
// the `history.pushState` it does on every switch, so a reload keeps the mode too.
const tracing = new URL(location).searchParams.get("trace") === "1";

// The saved outlines, by case name, as loaders rather than imports: the keys are known
// synchronously — which is what decides whether a case can replay at all — while the 90 to
// 180 kilobytes behind each one are fetched only for the case actually on screen.
const saved = import.meta.glob("../fixtures/*.outline.json");

/**
 * A portrait, drawn from its saved outlines where there are any, and traced where there are not.
 *
 * Tracing fetches tens of megabytes of weights and runs two networks, and it did so on every
 * single load of every single case — to produce outlines already sitting in test/fixtures. The
 * split this library is built around says that is unnecessary: `traceFace` ends the raster half
 * and everything after it is arithmetic over the outlines, so a replay draws exactly what a
 * trace would, in every panel that does not need the raster.
 *
 * Exactly one panel does. `segmentation` is the masks, which are megabytes and are deliberately
 * not stored, so a replayed case shows nine panels of the ten — the photograph included, since
 * that is in test/images and costs a `loadImage`.
 *
 * What is given up is worth saying plainly: this page is the only place the models run on your
 * machine. The suite cannot run them, and nothing compares a fresh trace against the stored
 * outlines, so that check was always by eye — but it was the only one there is. `?trace=1` is
 * how you get it back, and it is also the only way to save a new fixture, which is why the Save
 * button is off without it.
 */
function facetCase(name, file, options) {
  const fixture = saved[`../fixtures/${name}.outline.json`];
  // A case with no fixture yet has nothing to replay and traces whatever the address says.
  const replaying = !tracing && Boolean(fixture);

  const run = async () => {
    if (replaying) {
      const outlines = (await fixture()).default;
      return replayPanels(outlines, {
        // The options the fixture was saved with, so a replay reproduces it rather than the
        // case's current ones — the same rule the report cases follow.
        options: outlines.options ?? options ?? {},
        photo: await loadImage(`./images/${file}`),
        note: `Replayed from test/fixtures/${name}.outline.json — no models ran, so there is no segmentation panel.`,
        measured: "add &trace=1 to the address to run the models and save a new fixture",
        faint: true,
      });
    }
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
  // Only a traced case has anything new to write; a replay would overwrite a fixture with
  // itself. `replaying` as well, so the button can say which of the two reasons it is.
  run.savable = !replaying;
  run.replaying = replaying;
  return run;
}

export const portraitMan = facetCase("portraitMan", "portrait.jpg");

// A knit hat, which is the only case that exercises the hat region.
export const portraitBeanie = facetCase("portraitBeanie", "beanie.jpg");

// Glasses, and a face tilted steeply back: a hard pose for the landmarker.
export const portraitGlasses = facetCase("portraitGlasses", "glasses.jpg");

// Long hair falling past the shoulders, the largest hair region of the set.
export const portraitLongHair = facetCase("portraitLongHair", "longhair.jpg");

// A full side profile, where one ear is square on and the other is hidden.
export const portraitProfile = facetCase("portraitProfile", "profile.jpg");

// Short curly hair and no accessories, so the hair is the whole silhouette.
export const portraitCurls = facetCase("portraitCurls", "curls.png");

// A beanie over long hair: hat and hair both run off the bottom of the frame.
export const portraitWoolhat = facetCase("portraitWoolhat", "woolhat.png");

// A full beard, which the segmenter has no label for and reads as skin or hair.
export const portraitBeard = facetCase("portraitBeard", "beard.png");

// A beanie, round glasses and a high collar at once, with the head turned away.
export const portraitFleece = facetCase("portraitFleece", "fleece.png");

// A veil billowing over the head and hands holding a cup: the only case with a hat region
// that is nothing like a hat, and the only one where something crosses the face.
export const portraitVeil = facetCase("portraitVeil", "veil.png");

// Two people in one frame, which is the only case with more than one face. The second face's
// regions carry a `#2` suffix — `nose#2`, `leftIris#2` — so it is also the only case that
// exercises those names end to end, from the landmarker through tracing to the palette.
export const portraitPair = facetCase("portraitPair", "pair.jpg");

// Six cases with no photograph behind them.
//
// They came from the "Looks off?" table rather than from a picture in test/images: each is
// somebody's traced outlines, sent with a complaint, one of them reading in full "three
// circles". Three of them were the same bug — the pipeline had no idea that a pair of glasses
// has two lenses — the fourth is a set of three faults in how a shape is cut up, and the last
// two are both a hole filled in. They are
// here, beside the portraits, because that is where a case gets looked at. The live reports are
// still their own category; these are the ones that were fixed, kept so they cannot break again
// quietly.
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

// Not a glasses case, and the only one here that is about how a shape comes apart rather than
// what it was read as. One complaint, three faults, each fixed in a different place:
//
//   - Two falls of hair were drawn welded together, touching at exactly 0.00px with a seam of
//     25.2px asked for. `closest` in separate.js returned one edge where the nearest distance is
//     very often a tie, and a corner shared by two shapes stands at distance zero from both of
//     this shape's edges meeting there. Lobes split from one region always share a whole border,
//     so every pair of them hit it.
//   - A cloth piece came off concave and stair-stepped at 5% of the picture, neither a triangle
//     nor a trapezoid, because `absorb` sewed pieces together and nothing cut the union up again.
//   - A neck was drawn with a horn off its side: a shape of 0.153% clearing the old `speck` floor
//     of 0.15% by a fiftieth, carving into one piece, so nothing downstream could cut or merge it.
//
// Kept because the first of those is the kind of fault that hides: the pair did not overlap, so
// every overlap test passed, and the picture was simply welded.
export const reportWeldedHair = reportCase(
  weldedHair,
  "Two falls of hair drawn welded together with no seam, a stair-stepped five-sided cloth piece at 5% of the picture, and a horn off the side of the neck.",
);

// The two cases where a region wrapped round something and the hole was filled in. `decompose`
// measured a hollow region on the area its rings enclose and then handed back the outer ring
// alone, so the shape it returned was solid — a lobe that claimed ground the region did not
// have. Both of these are that one line, and they fail differently enough to be worth keeping
// apart.
//
// Hair down both sides closing under the chin makes the face a hole. A head of hair's outer
// silhouette is nearly convex, so the horseshoe passed the solidity test on its net area at
// 0.721 and came back solid: one lobe at a third of the picture, drawn as a single five-point
// polygon over the face and cut into two pieces. Fixing the guard was not enough on its own,
// because a horseshoe scores 0.688 and the merge was still happy to build one, and no cover of
// four corners can go round a face without crossing it. So a merge is also refused when more
// than a quarter of the lobe is hole.
export const reportHairOverFace = reportCase(
  hairOverFace,
  "Hair falling down both sides was drawn as one shape straight over the face, which is what filling in the face-shaped hole leaves behind.",
);

// The same line, on a coat, and the one that shows how little it takes. The hole here is
// 1038px2 against a floor of 1036.8 — caught by a fifth of a thousandth of the picture — and
// filling it moved 4599px2 of coat onto the neck, four times the hole itself, because a filled
// hole changes the lobe's convexity and so every decision after it. Kept as the reminder that
// the floor is a setting and not a bound.
export const reportCoatOverNeck = reportCase(
  coatOverNeck,
  "A coat and a neck drawn overlapping, from a hole in the coat barely above the floor that may be filled in.",
);

