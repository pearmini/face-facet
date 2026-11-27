import {schemeObservable10} from "d3-scale-chromatic";
import {create} from "d3-selection";
import rough from "roughjs";

const [blue, yellow, coral, teal, green, pink, purple, lightBlue, brown] = schemeObservable10;

const regionColors = {
  leftIris: green,
  rightIris: green,
  nose: coral,
  mouth: coral,
  leftEar: yellow,
  rightEar: yellow,
  skin: lightBlue,
  hair: purple,
  hat: pink,
  neck: teal,
  cloth: blue,
  leftBrow: brown,
  rightBrow: brown,
};

function colorOf(shape, random) {
  return regionColors[shape.region] ?? schemeObservable10[Math.floor(random() * schemeObservable10.length)];
}

// Filled shapes carry no stroke: the gaps between them are in the geometry, so drawing a seam
// on top as well would double the separation and eat into every shape.
export function renderShapes(
  shapes,
  {width = 400, height = 400, random, background = "black", filled = true, strokeWidth = 9} = {},
) {
  const svg = create("svg")
    .attr("xmlns", "http://www.w3.org/2000/svg")
    .attr("width", width)
    .attr("height", height)
    .attr("viewBox", `0 0 ${width} ${height}`);

  svg.append("rect").attr("width", width).attr("height", height).attr("fill", background);

  for (const shape of shapes) {
    const color = random ? colorOf(shape, random) : (regionColors[shape.region] ?? "#0000FF");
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
    node
      .attr("fill", filled ? color : "none")
      .attr("stroke", filled ? "none" : color)
      .attr("stroke-width", filled ? 0 : strokeWidth)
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

// Lays out the panels at one display width, wrapping to the next row when they run out of
// space, so the panels can be large enough to judge without the page deciding how many fit.
export function compare(nodes, {width = 320} = {}) {
  const row = create("div")
    .style("display", "flex")
    .style("flex-wrap", "wrap")
    .style("gap", "12px")
    .style("align-items", "flex-start");
  for (const node of nodes) {
    row
      .append(() => node)
      .style("width", `${width}px`)
      .style("height", "auto");
  }
  return row.node();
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
export function renderRough(shapes, {width = 400, height = 400, random, background = "black", seed = 42} = {}) {
  const svg = create("svg")
    .attr("xmlns", "http://www.w3.org/2000/svg")
    .attr("width", width)
    .attr("height", height)
    .attr("viewBox", `0 0 ${width} ${height}`);

  svg.append("rect").attr("width", width).attr("height", height).attr("fill", background);

  const sketch = rough.svg(svg.node());
  shapes.forEach((shape, i) => {
    const color = random ? colorOf(shape, random) : (regionColors[shape.region] ?? "#0000FF");
    const style = {
      stroke: color,
      strokeWidth: 2,
      fill: color,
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
