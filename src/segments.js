let loadPromise = null;

// Exported for the same reason as the landmarker's loader, and with more at stake: this is the
// model that costs seconds, and it is tens of megabytes before it costs anything at all.
export async function loadSegmenter() {
  if (!loadPromise) {
    // The promise is cleared if it rejects. Memoizing a rejection means a blip during the
    // download is permanent: every later call awaits the same failed promise and fails at once,
    // until the page is reloaded. Clearing it lets the next attempt try again.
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
      });
      return segmenter;
    })().catch((error) => {
      loadPromise = null;
      throw error;
    });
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
