let loadPromise = null;

async function ensureModel() {
  if (!loadPromise) {
    loadPromise = (async () => {
      const {pipeline} = await import("@huggingface/transformers");
      const hasWebGPU = typeof navigator !== "undefined" && !!navigator.gpu && !!(await navigator.gpu.requestAdapter().catch(() => null));
      const segmenter = await pipeline(
        "image-segmentation",
        "Xenova/face-parsing",
        hasWebGPU ? {device: "webgpu", dtype: "fp32"} : {dtype: "q8"},
      );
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
  const segmenter = await ensureModel();
  const segmentation = await segmenter(toInput(image));
  return segmentation.map(({label, mask}) => ({
    label,
    mask: {width: mask.width, height: mask.height, data: mask.data, channels: mask.channels},
  }));
}
