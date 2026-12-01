import {faceLandmarks} from "./landmarks.js";
import {faceSegments} from "./segments.js";
import {faceRegions} from "./regions.js";
import {traceRegions} from "./trace.js";
import {faceShapes, withDefaults} from "./shapes.js";

// The options and their defaults live in shapes.js and are passed straight through. Listing
// them again here, as this once did, put the same fourteen numbers in two files and made the
// ones in shapes.js unreachable through `facet` — so the two could disagree and only the dead
// copy would say so.
// `hooks` is a third argument rather than another option, because an option is data: it gets
// merged through `withDefaults`, written into a fixture, and stored beside a saved picture. A
// callback has no business in any of that. `onStage` is called with "landmarks", "segmentation"
// and "geometry" as each begins — the three are worth telling apart because they cost 25ms, six
// seconds, and eighty milliseconds, so a caller showing one undivided spinner is lying about
// which of them it is waiting for.
export async function facet(image, options = {}, {onStage} = {}) {
  const stage = (name) => {
    if (onStage) onStage(name);
  };
  const {inset} = withDefaults(options);
  const width = image.naturalWidth ?? image.width;
  const height = image.naturalHeight ?? image.height;
  stage("landmarks");
  const {landmarks, irisConnections} = await faceLandmarks(image);
  if (!landmarks) {
    return {
      width,
      height,
      shapes: [],
      lobes: [],
      placements: [],
      triangles: [],
      contours: [],
      outlines: null,
      segmentation: [],
      landmarks: null,
      notes: [],
    };
  }
  stage("segmentation");
  const segmentation = await faceSegments(image);
  stage("geometry");
  const regions = faceRegions(landmarks, segmentation, irisConnections, {width, height});
  // The masks end here. Everything after this line is arithmetic on the outlines, so it can be
  // saved to a file and replayed to the same picture without the models or the photograph.
  const outlines = traceRegions(regions, {width, height, inset});
  const {shapes, contours, lobes, placements, triangles, notes} = faceShapes(outlines, options);
  return {width, height, shapes, lobes, placements, triangles, contours, outlines, segmentation, landmarks, notes};
}
