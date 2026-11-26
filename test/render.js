import {schemeObservable10} from "d3-scale-chromatic";
import {create} from "d3-selection";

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

// Touching shapes are told apart by a stroke in the background colour, which reads as a seam
// between them without the geometry itself having to pull apart.
export function renderShapes(
  shapes,
  {width = 400, height = 400, random, background = "black", stroke = background, filled = true, strokeWidth = filled ? 6 : 9} = {},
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
          : shape.holes?.length
          // A region that wraps right round another has a hole in it, which needs a path:
          // evenodd leaves the inner ring empty instead of filling over it.
          ? svg
              .append("path")
              .attr("d", [shape.points, ...shape.holes].map((r) => `M${r.map((p) => p.join(",")).join("L")}Z`).join(""))
              .attr("fill-rule", "evenodd")
          : svg.append("polygon").attr("points", shape.points.map((p) => p.join(",")).join(" "));
    // Only the facets are seamed: they tile against one another, while the features stand
    // alone with clearance already around them.
    node
      .attr("fill", filled ? color : "none")
      .attr("stroke", filled ? (shape.feature ? "none" : stroke) : color)
      .attr("stroke-width", strokeWidth)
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

// Lays out the panels in a row, each scaled to the same display width.
export function compare(nodes, {width = 215} = {}) {
  const row = create("div").style("display", "flex").style("gap", "12px").style("align-items", "flex-start");
  for (const node of nodes) {
    row.append(() => node).style("width", `${width}px`).style("height", "auto");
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

// The panels with a table under them: what the segmenter found, what was traced from it, and
// what came out the far end. Guessing at a region that went missing is slower than reading it.
export function report(panels, rows, note) {
  const box = create("div");
  box.append(() => panels);
  box.append("div").style("font", "12px ui-monospace, monospace").style("color", "#888").style("margin", "6px 0 2px").text(note);
  const table = box.append("table").style("font", "12px ui-monospace, monospace").style("border-collapse", "collapse");
  const columns = ["region", "traced", "drawn", "points", "kept"];
  table
    .append("tr")
    .selectAll("th")
    .data(columns)
    .join("th")
    .style("text-align", "left")
    .style("padding", "1px 10px 1px 0")
    .style("color", "#666")
    .text((d) => d);
  table
    .selectAll("tr.row")
    .data(rows)
    .join("tr")
    .attr("class", "row")
    .selectAll("td")
    .data((row) => columns.map((c) => row[c]))
    .join("td")
    .style("padding", "1px 10px 1px 0")
    .style("color", (d, i) => (i === 0 ? "#bbb" : "#888"))
    .text((d) => d);
  return box.node();
}
