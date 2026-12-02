const WASM_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.0-rc.20261026/wasm";
const FACE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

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
        numFaces: 1,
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

export async function faceLandmarks(image) {
  const {faceLandmarker, FaceLandmarker} = await loadLandmarker();
  const result = faceLandmarker.detect(image);
  const landmarks = result.faceLandmarks?.[0] ?? null;
  return {
    landmarks,
    irisConnections: landmarks
      ? {
          left: FaceLandmarker.FACE_LANDMARKS_LEFT_IRIS,
          right: FaceLandmarker.FACE_LANDMARKS_RIGHT_IRIS,
        }
      : null,
  };
}
