import node from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";

// A single file for a <script> tag, exposing `f2`.
//
// `inlineDynamicImports` is what makes this possible at all. The two models are reached through
// `await import(...)` so that an app can decide when to pay for them, and a dynamic import is a
// code split — which UMD cannot express, so the build failed outright until this was set. Here
// the split is collapsed and both libraries ride along in the one file.
//
// That costs the laziness of the *libraries* and keeps the laziness of the *weights*, which is
// the half that matters: @huggingface/transformers and @mediapipe/tasks-vision are about a
// megabyte minified between them, while the weights they fetch are tens of megabytes. `warmUp`
// still does its job. Anyone who wants the libraries loaded on demand should import `src/`
// through a bundler, which is the published entry point; this file is the convenience build.
const umd = {
  input: "src/index.js",
  output: {
    format: "umd",
    name: "f2",
    inlineDynamicImports: true,
  },
  plugins: [node()],
  onwarn(message, warn) {
    if (message.code === "CIRCULAR_DEPENDENCY") return;
    // transformers.js ships `/*#__PURE__*/` in positions rollup will not read. It is their
    // annotation, in their dist, and nothing here can move it.
    if (message.code === "INVALID_ANNOTATION" && message.id?.includes("@huggingface/transformers")) return;
    warn(message);
  },
};

export default [
  {
    ...umd,
    output: {
      ...umd.output,
      file: "dist/face-facet.umd.js",
    },
  },
  {
    ...umd,
    output: {
      ...umd.output,
      file: "dist/face-facet.umd.min.js",
    },
    plugins: [...umd.plugins, terser()],
  },
];
