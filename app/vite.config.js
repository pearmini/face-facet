import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";

// The app's own config, separate from the one at the repo root. That one sets `root: "test"` and
// mounts the Save button's `POST /fixture` endpoint for the dev page; neither belongs here, and
// pointing a single config at both would mean one of them served the wrong folder.
//
// `face-facet` resolves through a symlink to the repo root, so Vite reads library source from
// outside this folder. It allows that on its own because the root package.json declares a
// workspace, which is what `searchForWorkspaceRoot` looks for — if that ever stops being true,
// this needs an explicit `server.fs.allow`.
export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    // Pre-bundled because they are large and reached only after a user gesture, so leaving them
    // to be discovered mid-interaction costs a reload at the worst moment.
    include: ["@supabase/supabase-js", "@huggingface/transformers", "@mediapipe/tasks-vision"],
  },
  build: {
    // The segmenter and the landmarker are megabytes of wasm glue; warning about them on every
    // build trains you to ignore the warning that matters.
    chunkSizeWarningLimit: 2000,
  },
});
