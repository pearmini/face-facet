import {faceLandmarks} from "./landmarks.js";
import {faceSegments} from "./segments.js";
import {faceRegions} from "./regions.js";
import {faceShapes} from "./shapes.js";

export async function facet(
  image,
  {
    accuracy = 0.22,
    budget = 6,
    inset = 0,
    sample = 3,
  } = {},
) {
  const width = image.naturalWidth ?? image.width;
  const height = image.naturalHeight ?? image.height;
  const {landmarks, irisConnections} = await faceLandmarks(image);
  if (!landmarks) {
    return {width, height, shapes: [], contours: [], segmentation: [], landmarks: null};
  }
  const segmentation = await faceSegments(image);
  const regions = faceRegions(landmarks, segmentation, irisConnections, {width, height});
  const {shapes, contours} = faceShapes(regions, {
    width,
    height,
    accuracy,
    budget,
    inset,
    sample,
  });
  return {width, height, shapes, contours, segmentation, landmarks};
}
