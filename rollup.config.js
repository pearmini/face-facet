import node from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";

const umd = {
  input: "src/index.js",
  output: {
    format: "umd",
    name: "faceFacet",
  },
  plugins: [node()],
  onwarn(message, warn) {
    if (message.code === "CIRCULAR_DEPENDENCY") return;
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
