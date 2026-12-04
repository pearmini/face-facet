// SVG attribute names, as React wants them.
//
// `shapeNode` returns what SVG itself calls these — `stroke-width`, `stroke-linejoin` — which is
// right for the two consumers that are not React: the sprite baker serializes them into an SVG
// document, and the dev page hands them to `d3.attr`. Both would break on camelCase.
//
// React is the odd one out: it wants `strokeWidth`, and warns to the console for every single
// piece of every single card otherwise — a gallery of twenty portraits produced a few hundred
// lines of "Invalid DOM property". Converted here, at the one boundary that needs it, rather
// than changing what `shapeNode` says an SVG attribute is called.
//
// Here rather than in `shared/watercolor.js` because that module is deliberately framework-free
// — it is shared with the dev page and the sprite baker, neither of which is React — and here
// rather than in either component because both of them need it and a verbatim second copy had
// already been written once.
export function reactAttributes(attributes) {
  return Object.fromEntries(
    Object.entries(attributes).map(([key, value]) => [key.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), value]),
  );
}
