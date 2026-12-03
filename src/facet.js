import {faceLandmarks} from "./landmarks.js";
import {faceSegments} from "./segments.js";
import {faceRegions} from "./regions.js";
import {traceRegions} from "./trace.js";
import {facePieces, withDefaults} from "./shapes.js";

// The options and their defaults live in shapes.js and are passed straight through. Listing
// them again here, as this once did, put the same fourteen numbers in two files and made the
// ones in shapes.js unreachable through `facet` — so the two could disagree and only the dead
// copy would say so.
export async function facet(image, options = {}) {
  const {inset} = withDefaults(options);
  const width = image.naturalWidth ?? image.width;
  const height = image.naturalHeight ?? image.height;
  const {faces, landmarks, irisConnections} = await faceLandmarks(image);
  if (!faces.length) {
    return {
      width,
      height,
      shapes: [],
      lobes: [],
      placements: [],
      pieces: [],
      contours: [],
      outlines: null,
      segmentation: [],
      landmarks: null,
      faces: [],
      notes: [],
    };
  }
  const segmentation = await faceSegments(image);
  // Every face, not just the first. The segmenter already covers them all — it labels the
  // image, not a person — so before this the extra faces arrived with hair and a collar and
  // no features at all.
  const regions = faceRegions(faces, segmentation, irisConnections, {width, height});
  // The masks end here. Everything after this line is arithmetic on the outlines, so it can be
  // saved to a file and replayed to the same picture without the models or the photograph.
  const outlines = traceRegions(regions, {width, height, inset});
  const {pieces, notes, stages} = facePieces(outlines, options);
  const {shapes, contours, lobes, placements} = stages;
  // `landmarks` stays the first face's, as it has always been. `faces` is the whole set, for a
  // caller that wants to know how many people are in the picture.
  return {
    width,
    height,
    shapes,
    lobes,
    placements,
    pieces,
    contours,
    outlines,
    segmentation,
    landmarks,
    faces,
    notes,
  };
}
