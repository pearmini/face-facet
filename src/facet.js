import {randomLcg} from "d3-random";
import {faceLandmarks} from "./landmarks.js";
import {faceSegments} from "./segments.js";
import {faceRegions} from "./regions.js";
import {faceShapes} from "./shapes.js";

export async function facet(
  image,
  {
    seed = 42,
    mergeRate = 0,
    detail = 7,
    gap = 0,
    clearance = 0.03,
    overlap = 6,
    minArea = 0,
    minCompactness = 0,
  } = {},
) {
  const width = image.naturalWidth ?? image.width;
  const height = image.naturalHeight ?? image.height;
  const {landmarks, irisConnections} = await faceLandmarks(image);
  if (!landmarks) {
    return {width, height, shapes: [], outlines: [], contours: [], segmentation: [], landmarks: null};
  }
  const segmentation = await faceSegments(image);
  const regions = faceRegions(landmarks, segmentation, irisConnections, {width, height});
  const random = randomLcg(seed);
  const {shapes, outlines, contours} = faceShapes(regions, {
    width,
    height,
    random,
    mergeRate,
    detail,
    gap,
    clearance,
    overlap,
    minArea,
    minCompactness,
  });
  return {width, height, shapes, outlines, contours, segmentation, landmarks};
}
