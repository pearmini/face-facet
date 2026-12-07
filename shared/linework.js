// The same shapes as line work rather than as washes.
//
// Mostly for showing the working: `facePieces` returns `stages.{contours, lobes, placements,
// shapes}` in the same format as `pieces`, so one function draws any step of the pipeline, or
// the finished thing, or `outlines` — which is the only argument here not already in image
// space, its rings being in the mask's own coordinates.
import {colorOf, isDrawable, makePalette, orderOf, shapeNode} from "./watercolor.js";

// Eight colours, which are Dark2. Darker than the washes because this is ink on white, where
// Observable 10 reads as washed out.
const DARK2 = ["#1b9e77", "#d95f02", "#7570b3", "#e7298a", "#66a61e", "#e6ab02", "#a6761d", "#666666"];

const NS = "http://www.w3.org/2000/svg";

// A ring and its holes as one closed path. `scale` lifts mask coordinates into image space.
function toPath(rings, sx, sy) {
  return rings.map((ring) => "M" + ring.map(([x, y]) => `${x * sx},${y * sy}`).join("L") + "Z").join("");
}

/**
 * @param input `outlines`, `pieces`, or any of `stages.*`.
 * @returns a detached `SVGSVGElement`.
 */
export function linework(
  input,
  {
    // Taken from `outlines` when it is the thing being drawn, since it carries them.
    width = input?.width,
    height = input?.height,
    pad = 0,
    stroke = 3,
    // Hollow by default: these are read by their edges, and filling them hides the one thing
    // worth seeing, which is where two shapes do and do not meet.
    fill = false,
    ink, // one colour for everything, instead of one per feature
    colors = DARK2,
    domain, // the feature order, or the shapes to take it from — pass `pieces` to every panel
    palette,
    size, // rendered width in px; the frame's own width if left out
    document: doc = globalThis.document,
  } = {},
) {
  if (!(width > 0) || !(height > 0)) throw new Error("linework: width and height are required");
  if (!doc) throw new Error("linework: no document — pass one, e.g. from jsdom");

  const el = (name, attributes) => {
    const node = doc.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attributes)) if (value != null) node.setAttribute(key, value);
    return node;
  };

  const regions = input?.regions;
  const shapes = regions ? regions.map((region) => ({region: region.name})) : input.filter(isDrawable);
  const paint = palette ?? makePalette(orderOf(domain, shapes), colors);

  const box = [-pad, -pad, width + pad * 2, height + pad * 2];
  const svg = el("svg", {
    xmlns: NS,
    viewBox: box.join(" "),
    width: size ?? box[2],
    height: size ? (size * box[3]) / box[2] : box[3],
  });

  if (regions) {
    for (const region of regions) {
      const color = ink ?? colorOf({region: region.name}, paint);
      const hollow = {fill: fill ? color : "none", stroke: color, "stroke-width": stroke};
      if (region.rings?.length && region.mask) {
        svg.append(
          el("path", {
            d: region.rings
              .map((part) => toPath(part, width / region.mask.width, height / region.mask.height))
              .join(""),
            // evenodd because the holes are the point: the face is a hole in the hair.
            "fill-rule": "evenodd",
            ...hollow,
          }),
        );
      } else if (region.type === "circle") {
        svg.append(el("circle", {cx: region.cx, cy: region.cy, r: region.radius, ...hollow}));
      } else if (region.points) {
        svg.append(el("polygon", {points: region.points.map((p) => p.join(",")).join(" "), ...hollow}));
      }
    }
    return svg;
  }

  for (const shape of shapes) {
    const color = ink ?? colorOf(shape, paint);
    const {name, attributes} = shapeNode(shape, {fill: color, strokeWidth: stroke});
    // `shapeNode` paints for the washes, which fill. A lens is already a hollow band and stays
    // one; everything else loses its fill unless asked for.
    svg.append(el(name, fill || shape.thickness ? attributes : {...attributes, fill: "none"}));
  }
  return svg;
}
