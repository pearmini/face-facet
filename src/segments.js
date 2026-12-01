let loadPromise = null;

// Exported for the same reason as the landmarker's loader, and with more at stake: this is the
// model that costs seconds, and it is tens of megabytes before it costs anything at all.
//
// `onProgress` is handed straight to Transformers.js as its `progress_callback`, and only the
// call that actually starts the load can be heard — the pipeline is built once and shared, so a
// later caller passing a callback is asking about a download that is already over. It is left
// off entirely when nobody is listening, so the unobserved path is the one this always had.
export async function loadSegmenter({onProgress} = {}) {
  if (!loadPromise) {
    loadPromise = (async () => {
      const {pipeline} = await import("@huggingface/transformers");
      const hasWebGPU =
        typeof navigator !== "undefined" &&
        !!navigator.gpu &&
        !!(await navigator.gpu.requestAdapter().catch(() => null));
      // The device may vary with the machine, the precision may not. Choosing fp32 on a GPU and
      // the quantised weights without one is choosing a different model, and a different model
      // draws a different face: lobes appear and vanish between one machine and the next, and
      // measuring the output on one says nothing about the other.
      const segmenter = await pipeline("image-segmentation", "Xenova/face-parsing", {
        ...(hasWebGPU ? {device: "webgpu"} : null),
        dtype: "fp32",
        ...(onProgress ? {progress_callback: onProgress} : null),
      });
      return segmenter;
    })();
  }
  return loadPromise;
}

function toInput(image) {
  if (typeof image === "string") return image;
  if (image instanceof HTMLCanvasElement) return image;
  if (image.src) return image.src;
  return image;
}

export async function faceSegments(image) {
  const segmenter = await loadSegmenter();
  const segmentation = await segmenter(toInput(image));
  return segmentation.map(({label, mask}) => ({
    label,
    mask: {width: mask.width, height: mask.height, data: mask.data, channels: mask.channels},
  }));
}
