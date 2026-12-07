// The watercolour look: the two filter stacks, the colours, and how a piece becomes a mark.
//
// Outside `src/`, because the library returns geometry and draws nothing. Not inside the app or
// the dev page either: they paint the same washes three ways — React elements, a serialized SVG
// per piece to rasterize, `d3-selection` against a live document — and a copy each would drift
// until someone compared a screenshot with their phone. Published as part of `face-facet/draw`,
// narrowed by `index.js` beside it to `watercolor()`, which `linework.js` joins. Nothing is imported, so nothing lands in
// the lockfile of somebody who installed this for its geometry and never paints.

// The default colours, which are Observable 10. Any list of any length works instead.
const OBSERVABLE10 = [
  "#4269d0",
  "#efb118",
  "#ff725c",
  "#6cc5b0",
  "#3ca951",
  "#ff8ab7",
  "#a463f2",
  "#97bbf5",
  "#9c6b4e",
  "#9498a0",
];

let count = 0; // so two pictures in one document cannot share a filter id

// The ground the washes are laid on. They multiply, so black would simply swallow them.
export const PAPER = "#fbf8f1";

// The three numbers that make the mark. Together here because four files each declared their own
// 18 / 0.08 / 3.5, and a tuning pass left the gallery cards in a different medium from the
// portraits beside them.
export const WASH = {wobble: 18, grain: 0.08, strokeWidth: 3.5};

// Room for the paint to spread, or the filter clips it square. Bounding-box fractions, so every
// shape grows by 40% of its own size — which also fixes the rectangle a sprite is baked at.
export const FILTER_REGION = {x: "-40%", y: "-40%", width: "180%", height: "180%"};

// A left and a right are one feature seen twice, so the side comes off before the colour is
// looked up. Both spellings arrive: this library's camel case, and the segmenter's `l_`/`r_`.
export function feature(region = "") {
  return (
    region
      .replace(/^[lr]_/, "")
      .replace(/^(left|right)(?=[A-Z])/, "")
      // `nose#2` is the second face's nose, and it is a nose: one picture of two people, not two.
      .replace(/#\d+$/, "")
      .toLowerCase()
  );
}

// Colour by feature, in the order features first appear, so nothing has to be listed and a
// region the segmenter invents still gets one. A fresh palette per render, not one module-level
// scale: shared, a card in a grid of portraits would take whichever colours it happened to load
// into. Which is what passing the order in is for — see `domainOf`.
export function makePalette(domain, colors = OBSERVABLE10) {
  // De-duplicated, because a stored order arrives from a public row and a name repeated in it
  // would eat a colour slot and shift every feature after it onto the wrong one.
  const order = domain ? [...new Set(domain)] : [];
  return (name) => {
    let i = order.indexOf(name);
    if (i < 0) i = order.push(name) - 1;
    return colors[i % colors.length];
  };
}

// The order colours are handed out in, as data. Store it and a picture keeps its colours.
export function domainOf(shapes) {
  const seen = [];
  for (const shape of shapes) {
    const name = feature(shape.region);
    if (!seen.includes(name)) seen.push(name);
  }
  return seen;
}

// `domain` is either the feature order itself or the shapes to take it from, so a caller with
// `pieces` in hand never has to name the order to make six panels agree.
export function orderOf(domain, fallback) {
  if (!domain) return domainOf(fallback);
  return domainOf(domain.map((d) => (typeof d === "string" ? {region: d} : d)));
}

export function colorOf(shape, palette) {
  return palette(feature(shape.region));
}

function areaOf(shape) {
  if (shape.type === "circle") return Math.PI * shape.radius * shape.radius;
  if (shape.type === "ellipse") return Math.PI * shape.rx * shape.ry;
  const points = shape.points ?? [];
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

// A big wash wanders further than a small one, so the iris does not ripple like a coat.
export function reachOf(shape, wobble) {
  return Math.max(2, Math.min(wobble, Math.sqrt(areaOf(shape)) / 9));
}

export function paperFilterMarkup(grain) {
  return `<feTurbulence type="fractalNoise" baseFrequency="${grain}" numOctaves="2"></feTurbulence>
     <feColorMatrix values="0 0 0 0 0, 0 0 0 0 0, 0 0 0 0 0, 0 0 0 -0.15 1.03" result="texture"></feColorMatrix>
     <feComposite in="SourceGraphic" in2="texture" operator="in"></feComposite>`;
}

// `seed` is the shape's index, so a piece keeps its own grain wherever it is drawn from.
export function washFilterMarkup(seed, reach) {
  return `<feTurbulence type="fractalNoise" baseFrequency="0.01" numOctaves="4" seed="${seed * 7 + 3}" result="noise"></feTurbulence>
       <feDisplacementMap in="SourceGraphic" in2="noise" scale="${reach}" xChannelSelector="R" yChannelSelector="G" result="edge"></feDisplacementMap>
       <feGaussianBlur in="edge" stdDeviation="${reach / 3}" result="blur"></feGaussianBlur>
       <feColorMatrix in="blur" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 19 -9" result="threshold"></feColorMatrix>
       <feComposite in="edge" in2="threshold" operator="atop"></feComposite>`;
}

// Whether a shape carries the fields its own `type` needs. `pieces` can arrive from a public
// insert, and a malformed one throws inside render rather than drawing wrongly.
export function isDrawable(shape) {
  if (!shape || typeof shape !== "object") return false;
  if (shape.region !== undefined && typeof shape.region !== "string") return false;
  const number = (v) => typeof v === "number" && Number.isFinite(v);
  if (shape.type === "circle") return number(shape.cx) && number(shape.cy) && number(shape.radius);
  if (shape.type === "ellipse") {
    return number(shape.cx) && number(shape.cy) && number(shape.rx) && number(shape.ry) && number(shape.rotate);
  }
  return (
    Array.isArray(shape.points) &&
    shape.points.length >= 3 &&
    shape.points.every((p) => Array.isArray(p) && number(p[0]) && number(p[1]))
  );
}

// An element name and its attributes rather than markup, so `d3-selection` can set them one at a
// time and the sprite baker can serialize them without either knowing what the other does.
export function shapeNode(shape, {fill, strokeWidth}) {
  const band = shape.thickness;
  const paint = {
    fill: band ? "none" : fill,
    stroke: fill,
    "stroke-width": band ?? strokeWidth,
    "stroke-linejoin": "round",
  };
  if (shape.type === "circle") {
    return {name: "circle", attributes: {cx: shape.cx, cy: shape.cy, r: shape.radius, ...paint}};
  }
  if (shape.type === "ellipse") {
    return {
      name: "ellipse",
      attributes: {
        cx: shape.cx,
        cy: shape.cy,
        rx: shape.rx,
        ry: shape.ry,
        // Radians in the geometry, degrees in SVG; about its own centre, which frames the wash too.
        transform: `rotate(${(shape.rotate * 180) / Math.PI} ${shape.cx} ${shape.cy})`,
        ...paint,
      },
    };
  }
  return {
    name: "polygon",
    attributes: {points: shape.points.map((p) => p.join(",")).join(" "), ...paint},
  };
}

// The whole picture, in one call, and the only thing here that touches the DOM. Returns a
// detached `SVGSVGElement`: append it, or serialize it with `XMLSerializer`. Reads nothing from
// the document but `createElementNS`, so a `document` can be passed in and this runs on jsdom.
export function watercolor(
  shapes = [],
  {
    width,
    height,
    background = PAPER,
    colors = OBSERVABLE10,
    // `domain` is a feature order or the shapes to take it from; `palette` is a ready-made
    // scale and beats both.
    domain,
    palette,
    wobble = WASH.wobble,
    grain = WASH.grain,
    strokeWidth = WASH.strokeWidth,
    // Separation can push a piece past the frame it was measured in, and a wash further still.
    pad = 24,
    document: doc = globalThis.document,
  } = {},
) {
  if (!(width > 0) || !(height > 0)) throw new Error("watercolor: width and height are required");
  if (!doc) throw new Error("watercolor: no document — pass one, e.g. from jsdom");

  const NS = "http://www.w3.org/2000/svg";
  const el = (name, attributes) => {
    const node = doc.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attributes ?? {})) node.setAttribute(key, value);
    return node;
  };

  // Unique across the document: two pictures, and the second would reach for the first's filters.
  const mark = `facet${count++}`;
  const pieces = shapes.filter(isDrawable);
  const paint = palette ?? makePalette(orderOf(domain, pieces), colors);
  const box = [-pad, -pad, width + pad * 2, height + pad * 2];

  const svg = el("svg", {xmlns: NS, width: box[2], height: box[3], viewBox: box.join(" ")});
  const defs = el("defs");
  svg.append(defs);
  // The washes multiply, so over transparency there is nothing for them to deepen against.
  if (background) svg.append(el("rect", {x: box[0], y: box[1], width: box[2], height: box[3], fill: background}));

  const paper = el("filter", {id: `${mark}-paper`, ...FILTER_REGION});
  paper.innerHTML = paperFilterMarkup(grain);
  defs.append(paper);

  pieces.forEach((piece, i) => {
    const wash = el("filter", {id: `${mark}-wash${i}`, ...FILTER_REGION});
    wash.innerHTML = washFilterMarkup(i, reachOf(piece, wobble));
    defs.append(wash);

    const {name, attributes} = shapeNode(piece, {fill: colorOf(piece, paint), strokeWidth});
    const node = el(name, {...attributes, filter: `url(#${mark}-wash${i})`});
    if (piece.region) node.setAttribute("data-region", piece.region);

    // Each piece in its own group, because multiply applies between groups and not within one.
    const group = el("g", {filter: `url(#${mark}-paper)`, style: "mix-blend-mode: multiply"});
    group.append(node);
    svg.append(group);
  });

  return svg;
}
