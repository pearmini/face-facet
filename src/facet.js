import {faceLandmarks} from "./landmarks.js";
import {faceSegments} from "./segments.js";
import {faceRegions} from "./regions.js";
import {faceShapes} from "./shapes.js";

export async function facet(
  image,
  {
    floor = 3,
    ceiling = 5,
    pointCost = 0.01,
    inset = 0,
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
    floor,
    ceiling,
    pointCost,
    inset,
  });
  return {width, height, shapes, contours, segmentation, landmarks};
}
