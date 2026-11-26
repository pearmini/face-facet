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
    inset = 0,
    tolerance = 0.01,
    detailSteps = 8,
    detailStep = 2,
    insetStep = 0.02,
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
    inset,
    tolerance,
    detailSteps,
    detailStep,
    insetStep,
    minArea,
    minCompactness,
  });
  return {width, height, shapes, outlines, contours, segmentation, landmarks};
}
