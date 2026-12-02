const WASM_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.0-rc.20261026/wasm";
const FACE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

// How many faces the landmarker is built to look for.
//
// It is fixed at model creation, not per call, so this cannot be an option without rebuilding
// the model every time somebody changes it. Five is chosen as more than any photograph this is
// meant for and few enough to cost nothing: the detector stops at the faces it finds, so a
// portrait of one person does the same work it did when this said 1.
//
// It used to say 1, and that was the whole of the multi-face support: the segmenter labels
// every face in the frame, so two people came out with hair, neck and cloth apiece, and then
// exactly one of them got eyes, a nose and a mouth. The other was a bald silhouette.
const MAX_FACES = 5;

let loadPromise = null;

// Exported so the model can be fetched before anyone needs it. An app that waits until the
// first photograph to start downloading spends that wait twice: once on the network and once
// on inference, with nothing to show for either.
//
// The promise is memoized, so calling this and then `faceLandmarks` loads one model, not two.
export async function loadLandmarker() {
  if (!loadPromise) {
    loadPromise = (async () => {
      const {FaceLandmarker, FilesetResolver} = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
      const faceLandmarker = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {modelAssetPath: FACE_MODEL},
        runningMode: "IMAGE",
        numFaces: MAX_FACES,
      });
      return {faceLandmarker, FaceLandmarker};
    })().catch((error) => {
      // Not memoized on failure — see the note in segments.js.
      loadPromise = null;
      throw error;
    });
  }
  return loadPromise;
}

/**
 * Every face in the picture, left to right.
 *
 * Ordered by position rather than by whatever order the detector happened to return, so the
 * same photograph names the same person "face 2" on every machine and on every run. The
 * region names carry that number, and a name that moved would recolour a picture between
 * replays.
 */
export async function faceLandmarks(image) {
  const {faceLandmarker, FaceLandmarker} = await loadLandmarker();
  const result = faceLandmarker.detect(image);
  const faces = [...(result.faceLandmarks ?? [])].sort((a, b) => centreX(a) - centreX(b));
  return {
    faces,
    // The first face, which is what a one-face picture has and what the pipeline reported
    // before there could be more than one.
    landmarks: faces[0] ?? null,
    irisConnections: faces.length
      ? {
          left: FaceLandmarker.FACE_LANDMARKS_LEFT_IRIS,
          right: FaceLandmarker.FACE_LANDMARKS_RIGHT_IRIS,
        }
      : null,
  };
}

function centreX(landmarks) {
  let sum = 0;
  for (const point of landmarks) sum += point.x;
  return sum / landmarks.length;
}
