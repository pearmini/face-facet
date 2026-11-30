import {faceLandmarks} from "./landmarks.js";
import {faceSegments} from "./segments.js";
import {faceRegions} from "./regions.js";
import {traceRegions} from "./trace.js";
import {DEFAULTS, faceShapes} from "./shapes.js";

// The options and their defaults live in shapes.js and are passed straight through. Listing
// them again here, as this once did, put the same fourteen numbers in two files and made the
// ones in shapes.js unreachable through `facet` — so the two could disagree and only the dead
// copy would say so.
export async function facet(image, options = {}) {
  const {inset} = {...DEFAULTS, ...options};
  const width = image.naturalWidth ?? image.width;
  const height = image.naturalHeight ?? image.height;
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
  const segmentation = await faceSegments(image);
  const regions = faceRegions(landmarks, segmentation, irisConnections, {width, height});
  // The masks end here. Everything after this line is arithmetic on the outlines, so it can be
  // saved to a file and replayed to the same picture without the models or the photograph.
  const outlines = traceRegions(regions, {width, height, inset});
  const {shapes, contours, lobes, placements, triangles, notes} = faceShapes(outlines, options);
  return {width, height, shapes, lobes, placements, triangles, contours, outlines, segmentation, landmarks, notes};
}
