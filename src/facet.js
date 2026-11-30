import {faceLandmarks} from "./landmarks.js";
import {faceSegments} from "./segments.js";
import {faceRegions} from "./regions.js";
import {faceShapes} from "./shapes.js";

export async function facet(
  image,
  {
    floor = 3,
    ceiling = 4,
    limit = 24,
    solidity = 0.65,
    tolerance = 0.005,
    gain = 0.04,
    slice = 0.024,
    seam = 0.035,
    keep = 0.45,
    speck = 0.0015,
    sliver = 0.001,
    bulk = 0.05,
    quads = 0.25,
    seed = 42,
    inset = 0,
  } = {},
) {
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
      segmentation: [],
      landmarks: null,
      notes: [],
    };
  }
  const segmentation = await faceSegments(image);
  const regions = faceRegions(landmarks, segmentation, irisConnections, {width, height});
  const {shapes, contours, lobes, placements, triangles, notes} = faceShapes(regions, {
    width,
    height,
    floor,
    ceiling,
    limit,
    solidity,
    tolerance,
    gain,
    slice,
    seam,
    keep,
    speck,
    sliver,
    bulk,
    quads,
    seed,
    inset,
  });
  return {width, height, shapes, lobes, placements, triangles, contours, segmentation, landmarks, notes};
}
