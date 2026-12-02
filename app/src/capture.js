// Getting a face into the library.
//
// `facet` takes an HTMLImageElement with a same-origin or blob src, or an HTMLCanvasElement, and
// nothing else: a <video> carrying a camera stream has no `src` and throws, and so does an
// ImageBitmap. A canvas satisfies all three things the pipeline asks of its input — MediaPipe's
// `detect`, the segmenter's `RawImage.read`, and `facet`'s own `naturalWidth ?? width` — so both
// paths here end at a canvas and the library never learns which one it came from.

/** Front camera, and a frame big enough that the working size below is a reduction, not a stretch. */
export const VIDEO_CONSTRAINTS = {
  video: {facingMode: "user", width: {ideal: 1280}, height: {ideal: 720}},
  audio: false,
};

// Both paths are normalized to this on the long side.
//
// Not for the segmenter's sake — face-parsing is a SegFormer whose processor resizes to a fixed
// input, so inference costs about the same whatever it is handed. The reason is consistency: how
// much detail a traced mask carries depends on its resolution, while `seam` and `slice` are
// fractions of the picture's span. Feed a 4000px phone photo down one path and a 1280px webcam
// frame down the other and the same face comes out differently cut. One working size, one answer.
//
// It also keeps the stored outlines near 90KB rather than 190KB, which the archive cares about.
export const WORK_MAX = 900;

function workingSize(width, height) {
  const scale = Math.min(1, WORK_MAX / Math.max(width, height));
  // Rounded, because a canvas with a fractional size silently floors it and the aspect drifts.
  return {width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale};
}

/**
 * Freezes the current video frame onto a canvas, mirrored.
 *
 * Mirrored here as well as in CSS: the preview is flipped so moving left moves left, and a
 * portrait that came back unflipped would not be the face the person was arranging. Done in the
 * same `drawImage` as the downscale rather than in a second pass, so the frame is resampled once.
 *
 * @param {HTMLVideoElement} video
 * @returns {{canvas: HTMLCanvasElement, width: number, height: number}}
 */
export function captureFromVideo(video) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) throw new Error("the camera has not produced a frame yet");

  // The centre square, which is exactly what the square preview shows: `object-fit: cover` on a
  // square box crops a 16:9 frame to its middle. Taking the whole frame instead would hand back
  // a wider picture than the one somebody just framed their face inside, and the sides it added
  // are the parts they could not see while arranging it.
  const side = Math.min(vw, vh);
  const sx = (vw - side) / 2;
  const sy = (vh - side) / 2;
  const {width} = workingSize(side, side);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = width;
  const context = canvas.getContext("2d", {willReadFrequently: false});
  // Mirrored, and resampled once: the crop, the flip and the downscale are one drawImage.
  context.save();
  context.scale(-1, 1);
  context.drawImage(video, sx, sy, side, side, -width, 0, width, width);
  context.restore();
  return {canvas, width, height: width};
}

const MAX_FILE_BYTES = 20 * 1024 * 1024;

/**
 * Decodes a chosen or dropped image file onto a canvas at the working size.
 *
 * @param {File|Blob} file
 * @returns {Promise<{canvas: HTMLCanvasElement, width: number, height: number}>}
 */
export async function captureFromFile(file) {
  if (file.type && !file.type.startsWith("image/")) {
    throw new Error(`${file.type || "that file"} is not an image`);
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`that photo is ${(file.size / 1024 / 1024).toFixed(0)}MB; 20MB is the limit`);
  }

  const source = await decode(file);
  const sw = source.width;
  const sh = source.height;
  const {width, height} = workingSize(sw, sh);
  const canvas = drawDownscaled(source, sw, sh, width, height);
  if (typeof source.close === "function") source.close();
  return {canvas, width, height};
}

// EXIF orientation is the trap here. A phone writes the sensor's pixels and a rotation flag
// beside them, so a portrait decodes as a landscape unless something applies the flag. An <img>
// honours it; `createImageBitmap` only does when asked, which is what the option is for.
async function decode(file) {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file, {imageOrientation: "from-image"});
    } catch {
      // Safari has historically refused some types here, and HEIC fails everywhere outside it.
      // An <img> is the broader decoder, so fall through rather than giving up.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return {width: image.naturalWidth, height: image.naturalHeight, image};
  } catch {
    throw new Error("that image could not be read — try a JPEG or PNG");
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Halving down to the target before the last step.
//
// `drawImage` samples a handful of source pixels per destination pixel, so going from 4000px to
// 900px in one call skips most of the photograph and aliases hair into noise — which the
// segmenter then traces as though it meant something. Repeated halving averages the whole frame.
function drawDownscaled(source, sw, sh, width, height) {
  const bitmap = source.image ?? source;
  let current = document.createElement("canvas");
  current.width = sw;
  current.height = sh;
  current.getContext("2d").drawImage(bitmap, 0, 0, sw, sh);

  let cw = sw;
  let ch = sh;
  while (cw > width * 2 && ch > height * 2) {
    const next = document.createElement("canvas");
    next.width = Math.max(width, Math.round(cw / 2));
    next.height = Math.max(height, Math.round(ch / 2));
    const context = next.getContext("2d");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(current, 0, 0, next.width, next.height);
    current = next;
    cw = next.width;
    ch = next.height;
  }

  if (cw === width && ch === height) return current;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(current, 0, 0, width, height);
  return canvas;
}

/**
 * What to say when the camera will not open.
 *
 * bio-glyph printed `error.message` and left it at that, which tells someone whose browser is
 * blocking the camera the same thing it tells someone who has no camera at all. The name is the
 * part worth branching on, and every branch here points at the upload path, which bio-glyph did
 * not have to offer.
 */
export function describeCameraError(error) {
  const name = error?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "The camera is blocked. Allow it in your browser's address bar, or upload a photo instead.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera on this device — upload a photo instead.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Another app is using the camera. Close it and try again, or upload a photo.";
  }
  if (name === "OverconstrainedError") {
    return "This camera cannot give the picture size we asked for — upload a photo instead.";
  }
  return "The camera would not start. Try again, or upload a photo instead.";
}
