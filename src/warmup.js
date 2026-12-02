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
// Call it on the first gesture rather than on page load: it is a large download, and someone
// who never points a camera at anything should not pay for it.
export async function warmUp() {
  // Both at once. They come from different hosts and neither waits on the other, so loading
  // them in sequence would simply add the two downloads together.
  await Promise.all([loadLandmarker(), loadSegmenter()]);
}
