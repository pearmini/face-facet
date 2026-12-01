import {loadLandmarker} from "./landmarks.js";
import {loadSegmenter} from "./segments.js";

// Fetches both models without asking them to look at anything.
//
// This exists because there is no way to warm the models up through `facet`. Handing it a blank
// canvas finds no face, and `facet` returns at that point without ever reaching the segmenter —
// which is the model worth warming, being tens of megabytes to download and seconds to run
// against the landmarker's twenty-five milliseconds. A warm-up that quietly skipped it would be
// worse than none, because it would look like it had worked.
//
// Call it on the first gesture rather than on page load: it is a large download, and someone who
// never points a camera at anything should not pay for it. The promises inside are memoized, so
// starting this and then running `facet` loads one copy of each model.
//
// `onProgress` reports the segmenter's download, which is the only part with a real percentage.
// The landmarker is fetched by MediaPipe, which says nothing while it works, so it is reported
// as a step that starts and finishes — count it as one, do not try to draw it as a fraction.
//
//   warmUp({onProgress: (event) => ...})
//
// The events are:
//
//   {stage: "landmarker", status: "loading" | "ready"}
//   {stage: "segmenter",  ...whatever Transformers.js reports: status, file, loaded, total, progress}
//
export async function warmUp({onProgress} = {}) {
  const report = (event) => {
    if (onProgress) onProgress(event);
  };

  // Both at once. They come from different hosts and neither waits on the other, so loading them
  // in sequence would simply add the two downloads together.
  const landmarker = (async () => {
    report({stage: "landmarker", status: "loading"});
    await loadLandmarker();
    report({stage: "landmarker", status: "ready"});
  })();

  const segmenter = loadSegmenter({
    onProgress: (event) => report({stage: "segmenter", ...event}),
  });

  await Promise.all([landmarker, segmenter]);
}
