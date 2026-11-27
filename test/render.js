import {schemeObservable10} from "d3-scale-chromatic";
import {scaleOrdinal} from "d3-scale";
import {create} from "d3-selection";
import rough from "roughjs";

// The ground the washes are laid on. Paper rather than black, because they multiply against
// it and black would simply swallow them; every other panel stays dark.
const PAPER = "#fbf8f1";

// A left and a right are the same feature seen twice, so the side is dropped before the
// colour is looked up and a pair comes out one colour. Handles both spellings a region arrives
// in: the camel case this library emits, and the l_/r_ the segmenter labels with.
function feature(region = "") {
  return region
    .replace(/^[lr]_/, "")
    .replace(/^(left|right)(?=[A-Z])/, "")
    .toLowerCase();
}

// Mondrian's palette: the three primaries he allowed himself, with the off-white and black
// that carry most of a De Stijl canvas, and the grey he painted planes in alongside them.
// The white is a shade lighter than the ground it sits on, so a white area still reads as an
// area rather than as a hole in the picture.
export const schemeMondrian = ["#d40920", "#1356a2", "#f7d842", "#faf8f2", "#141414", "#b3b0a7"];

// The canvas a De Stijl picture is painted on, rather than the white painted onto it.
export const LINEN = "#e7e3d8";

// The frame a panel draws into. `pad` widens the view around the picture without moving
// anything in it, so a shape that runs to the edge — a coat does, every time — keeps its
// stroke, its hatching and its wet edge instead of having them cut off at the border.
function frame(width, height, pad) {
  return {
    box: `${-pad} ${-pad} ${width + pad * 2} ${height + pad * 2}`,
    x: -pad,
    y: -pad,
    width: width + pad * 2,
    height: height + pad * 2,
  };
}

// Colour by feature, assigned in the order the features first appear. An ordinal scale rather
// than a table: nothing has to be listed, a region the segmenter invents still gets a colour,
// and every panel calls in the same order so they all agree.
const color = scaleOrdinal(schemeObservable10);

function colorOf(shape, scheme = color) {
  return scheme(feature(shape.region));
}

// Filled shapes carry no stroke: the gaps between them are in the geometry, so drawing a seam
// on top as well would double the separation and eat into every shape.
export function renderShapes(
  shapes,
  {
    width = 400,
    height = 400,
    background = "black",
    filled = true,
    strokeWidth = 9,
    scheme = color,
    outline = null,
    pad = 0,
  } = {},
) {
  const view = frame(width, height, pad);
  const svg = create("svg")
    .attr("xmlns", "http://www.w3.org/2000/svg")
    .attr("width", view.width)
    .attr("height", view.height)
    .attr("viewBox", view.box);

  svg
    .append("rect")
    .attr("x", view.x)
    .attr("y", view.y)
    .attr("width", view.width)
    .attr("height", view.height)
    .attr("fill", background);

  for (const shape of shapes) {
    const fill = colorOf(shape, scheme);
    const node =
      shape.type === "circle"
        ? svg.append("circle").attr("cx", shape.cx).attr("cy", shape.cy).attr("r", shape.radius)
        : shape.type === "ellipse"
          ? svg
              .append("ellipse")
              .attr("cx", shape.cx)
              .attr("cy", shape.cy)
              .attr("rx", shape.rx)
              .attr("ry", shape.ry)
              .attr("transform", `rotate(${(shape.rotate * 180) / Math.PI} ${shape.cx} ${shape.cy})`)
          : svg.append("polygon").attr("points", shape.points.map((p) => p.join(",")).join(" "));
    // Only the facets are seamed: they tile against one another, while the features stand
    // alone with clearance already around them.
    // A filled shape carries no stroke by default: the gaps are already in the geometry and a
    // seam drawn on top would double them. `outline` is for a style that wants one anyway —
    // De Stijl is black rules before it is anything else, and they are what holds a white
    // area apart from the canvas behind it.
    node
      .attr("fill", filled ? fill : "none")
      .attr("stroke", filled ? (outline ?? "none") : fill)
      .attr("stroke-width", filled && !outline ? 0 : strokeWidth)
      .attr("stroke-linejoin", "round")
      .attr("data-region", shape.region);
  }

  return svg.node();
}

const segmentColors = {
  skin: "#F2C9A0",
  nose: "#E08A5A",
  eye_g: "#9AA7B5",
  l_eye: "#3366FF",
  r_eye: "#33A0FF",
  l_brow: "#7A5230",
  r_brow: "#9A6A3C",
  l_ear: "#E0A080",
  r_ear: "#D08C68",
  mouth: "#C0392B",
  u_lip: "#E05A6A",
  l_lip: "#B03050",
  hair: "#4A3326",
  hat: "#6A4FBF",
  ear_r: "#D4AF37",
  neck_l: "#C0A060",
  neck: "#E8B890",
  cloth: "#2E7D5B",
};

// The label masks painted over one another, so the model's own view sits beside the geometry.
export function renderSegmentation(segmentation) {
  const canvas = document.createElement("canvas");
  if (!segmentation.length) return canvas;
  const {width, height} = segmentation[0].mask;
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const image = context.createImageData(width, height);
  for (const {label, mask} of segmentation) {
    if (mask.width !== width || mask.height !== height) continue;
    const color = segmentColors[label];
    if (!color) continue;
    const r = parseInt(color.slice(1, 3), 16);
    const g = parseInt(color.slice(3, 5), 16);
    const b = parseInt(color.slice(5, 7), 16);
    const channels = mask.channels ?? 1;
    for (let i = 0; i < width * height; i++) {
      if (mask.data[i * channels] <= 127) continue;
      image.data[i * 4] = r;
      image.data[i * 4 + 1] = g;
      image.data[i * 4 + 2] = b;
      image.data[i * 4 + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

// Lays out the panels a fixed number to a row, so the same step lands in the same column on
// every case and the page reads down as well as across.
//
// The row is as wide as the window and the columns share it, rather than each panel being a
// set number of pixels: a fixed width either overflows the screen on a narrow window or wastes
// a wide one, and the panels only have to be comparable with each other, not a certain size.
function gcd(a, b) {
  return b ? gcd(b, a % b) : a;
}

// Lays the panels out in rows of the given lengths, each row filling the width.
//
// A grid of as many columns as every row divides into, with each panel spanning its share, so
// rows of different lengths still come out the same width and the panels inside them differ.
// Shares of the window rather than a set number of pixels, since a fixed width either
// overflows a narrow window or wastes a wide one.
//
// By default the last four go on a row of their own — those are the drawn ones, worth seeing
// large — and everything before them shares the row above.
export function compare(nodes, {rows = [Math.max(1, nodes.length - 4), 4], gap = 12} = {}) {
  const columns = rows.reduce((a, b) => (a * b) / gcd(a, b), 1);
  const grid = create("div")
    .style("display", "grid")
    .style("grid-template-columns", `repeat(${columns}, minmax(0, 1fr))`)
    .style("gap", `${gap}px`)
    .style("width", "100%")
    .style("box-sizing", "border-box")
    .style("align-items", "start");

  const spans = rows.flatMap((count) => Array.from({length: count}, () => columns / count));
  nodes.forEach((node, i) => {
    grid
      .append(() => node)
      .style("grid-column", `span ${spans[i] ?? spans[spans.length - 1]}`)
      .style("width", "100%")
      .style("height", "auto");
  });
  return grid.node();
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// The same shapes drawn as if by hand.
//
// Rough.js redraws each outline as a few overshooting strokes and fills it with hatching, so
// the geometry stays exactly where it was put and only the mark changes. A seeded roughness
// keeps it the same from one run to the next, the way the rest of the pipeline is.
export function renderRough(shapes, {width = 400, height = 400, background = "black", seed = 42, pad = 0} = {}) {
  const view = frame(width, height, pad);
  const svg = create("svg")
    .attr("xmlns", "http://www.w3.org/2000/svg")
    .attr("width", view.width)
    .attr("height", view.height)
    .attr("viewBox", view.box);

  svg
    .append("rect")
    .attr("x", view.x)
    .attr("y", view.y)
    .attr("width", view.width)
    .attr("height", view.height)
    .attr("fill", background);

  const sketch = rough.svg(svg.node());
  shapes.forEach((shape, i) => {
    const fill = colorOf(shape);
    const style = {
      stroke: fill,
      strokeWidth: 2,
      fill,
      fillStyle: "hachure",
      hachureGap: 6,
      fillWeight: 2,
      roughness: 1.4,
      bowing: 1,
      // A seed per shape rather than per drawing, so adding one shape does not redraw the rest.
      seed: seed + i * 977,
    };
    const node =
      shape.type === "circle"
        ? sketch.circle(shape.cx, shape.cy, shape.radius * 2, style)
        : shape.type === "ellipse"
          ? sketch.ellipse(shape.cx, shape.cy, shape.rx * 2, shape.ry * 2, style)
          : sketch.polygon(shape.points, style);
    // Rough draws an ellipse axis-aligned, so the tilt goes on afterwards.
    if (shape.type === "ellipse" && shape.rotate) {
      node.setAttribute("transform", `rotate(${(shape.rotate * 180) / Math.PI} ${shape.cx} ${shape.cy})`);
    }
    node.setAttribute("data-region", shape.region);
    svg.node().appendChild(node);
  });

  return svg.node();
}

// Unique within the page, so two panels do not share a filter.
let brushCount = 0;

function areaOf(shape) {
  if (shape.type === "circle") return Math.PI * shape.radius * shape.radius;
  if (shape.type === "ellipse") return Math.PI * shape.rx * shape.ry;
  let sum = 0;
  const p = shape.points;
  for (let i = 0, n = p.length; i < n; i++) {
    const [x0, y0] = p[i];
    const [x1, y1] = p[(i + 1) % n];
    sum += x0 * y1 - x1 * y0;
  }
  return Math.abs(sum / 2);
}

// The same shapes as washes of paint, after Veltman's watercolor.
//
// Three things make the mark. Fractal noise displaces the outline, so a ruled edge comes out
// as a wandering one; a blur thrown through a very steep alpha curve turns that wandering blur
// back into a hard edge, which is the line a wet edge dries at; and a second, finer noise is
// multiplied over the result as the grain of the paper taking pigment unevenly.
//
// The notebook this follows got its wobble for free, because it was drawing coastlines. A
// polygon has none, so blurring and thresholding one only rounds its corners — the displacement
// is what this needed and that did not.
//
// Every wash multiplies, so where two overlap the colour deepens the way two passes of paint
// would, and each shape is its own group because multiply applies between groups and not
// within one. On a white ground: black would simply swallow them.
export function renderWatercolor(
  shapes,
  {width = 400, height = 400, background = PAPER, wobble = 18, grain = 0.08, strokeWidth = 3.5, pad = 0} = {},
) {
  const mark = `wc${brushCount++}`;
  const view = frame(width, height, pad);
  const svg = create("svg")
    .attr("xmlns", "http://www.w3.org/2000/svg")
    .attr("width", view.width)
    .attr("height", view.height)
    .attr("viewBox", view.box);

  const defs = svg.append("defs");
  svg
    .append("rect")
    .attr("x", view.x)
    .attr("y", view.y)
    .attr("width", view.width)
    .attr("height", view.height)
    .attr("fill", background);

  // Room for the paint to spread past the shape it came from, or the filter clips it square.
  const room = {x: "-40%", y: "-40%", width: "180%", height: "180%"};
  const paper = defs.append("filter").attr("id", `${mark}-paper`);
  Object.entries(room).forEach(([k, v]) => paper.attr(k, v));
  paper.html(
    `<feTurbulence type="fractalNoise" baseFrequency="${grain}" numOctaves="2"></feTurbulence>
     <feColorMatrix values="0 0 0 0 0, 0 0 0 0 0, 0 0 0 0 0, 0 0 0 -0.15 1.03" result="texture"></feColorMatrix>
     <feComposite in="SourceGraphic" in2="texture" operator="in"></feComposite>`,
  );

  shapes.forEach((shape, i) => {
    const fill = colorOf(shape);
    // A big wash wanders further than a small one, so the iris does not ripple like a coat.
    const reach = Math.max(2, Math.min(wobble, Math.sqrt(areaOf(shape)) / 9));
    const wash = defs.append("filter").attr("id", `${mark}-wash${i}`);
    Object.entries(room).forEach(([k, v]) => wash.attr(k, v));
    wash.html(
      `<feTurbulence type="fractalNoise" baseFrequency="0.01" numOctaves="4" seed="${i * 7 + 3}" result="noise"></feTurbulence>
       <feDisplacementMap in="SourceGraphic" in2="noise" scale="${reach}" xChannelSelector="R" yChannelSelector="G" result="edge"></feDisplacementMap>
       <feGaussianBlur in="edge" stdDeviation="${reach / 3}" result="blur"></feGaussianBlur>
       <feColorMatrix in="blur" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 19 -9" result="threshold"></feColorMatrix>
       <feComposite in="edge" in2="threshold" operator="atop"></feComposite>`,
    );

    const group = svg.append("g").attr("filter", `url(#${mark}-paper)`).style("mix-blend-mode", "multiply");

    const node =
      shape.type === "circle"
        ? group.append("circle").attr("cx", shape.cx).attr("cy", shape.cy).attr("r", shape.radius)
        : shape.type === "ellipse"
          ? group
              .append("ellipse")
              .attr("cx", shape.cx)
              .attr("cy", shape.cy)
              .attr("rx", shape.rx)
              .attr("ry", shape.ry)
              .attr("transform", `rotate(${(shape.rotate * 180) / Math.PI} ${shape.cx} ${shape.cy})`)
          : group.append("polygon").attr("points", shape.points.map((p) => p.join(",")).join(" "));

    node
      .attr("fill", fill)
      .attr("stroke", fill)
      .attr("stroke-width", strokeWidth)
      .attr("stroke-linejoin", "round")
      .attr("filter", `url(#${mark}-wash${i})`)
      .attr("data-region", shape.region);
  });

  return svg.node();
}
