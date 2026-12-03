import {faceLandmarks} from "./landmarks.js";
import {faceSegments} from "./segments.js";
import {faceRegions} from "./regions.js";
import {traceRegions} from "./trace.js";

// Everything the models do, and nothing else.
//
// This is the half that cannot be reproduced. Two neural networks run here, neither of which
// agrees with itself across machines: the landmarker runs float16, and the segmenter's lobes
// "appear and vanish between one machine and the next" (src/segments.js). So the picture a
// browser draws is that browser's, and a bug seen in one of them cannot be measured in another.
//
// What comes out is `outlines`: the regions as plain geometry, carrying the size of the image
// they were traced from. That is where the masks and the photograph stop. Hand it to
// `facePieces` now, or write it to a file and hand it over on another machine next year — it
// draws the same picture either way, which is what makes a saved portrait replayable and a bug
// report something other than somebody's face.
//
// `inset` is the only option here, and it belongs here: it is counted in mask pixels and is
// spent while tracing, so by the time there is geometry it has already been applied, and
// `outlines` records it so a replay reproduces.
export async function traceFace(image, {inset = 0} = {}) {
  const width = image.naturalWidth ?? image.width;
  const height = image.naturalHeight ?? image.height;
  const {faces, landmarks, irisConnections} = await faceLandmarks(image);
  // `outlines` is null rather than empty, so that "no face in the picture" is one check and
  // cannot be mistaken for a face that drew nothing.
  if (!faces.length) return {width, height, faces: [], outlines: null, debug: {landmarks: null, segmentation: []}};
  const segmentation = await faceSegments(image);
  // Every face, not just the first. The segmenter already covers them all — it labels the
  // image, not a person — so before this the extra faces arrived with hair and a collar and
  // no features at all.
  const regions = faceRegions(faces, segmentation, irisConnections, {width, height});
  // The masks end on this line. Nothing below it, here or in `facePieces`, touches a mask or a
  // photograph.
  const outlines = traceRegions(regions, {width, height, inset});
  return {
    width,
    height,
    // The whole set, for a caller that wants to know how many people are in the picture.
    faces,
    outlines,
    // By-products of the models, kept because they are the evidence when a region looks wrong,
    // and grouped under one name because most callers want none of it: `segmentation` is
    // megabytes of raw masks, and `landmarks` is the first face's only.
    debug: {landmarks, segmentation},
  };
}
