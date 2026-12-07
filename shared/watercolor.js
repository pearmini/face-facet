// The watercolour look, as strings and numbers.
//
// It lives here, outside `src/` and outside `test/`, because two very different things draw it
// and neither should own it. The dev page builds it with `d3-selection` against a live DOM; the
// app serializes it into a standalone SVG, rasterizes that once per piece, and flies the sprites
// in. If each kept its own copy of the filters the two would drift, and the drift would be
// invisible until someone compared a screenshot with the thing on their phone.
//
// So nothing in here touches the DOM. Every export is a string, a number, or a function of
// plain data — which is also what makes the app's "does the landed picture match the dev page"
// check meaningful: both sides are reading the same definition.
//
// `src/` does not import this and the entry point does not re-export it, so the library itself
// still returns geometry and draws nothing. It is published beside it, as `face-facet/watercolor`,
// because the look is the part nobody can rediscover from `pieces` alone: the two filter stacks,
// the area-to-wobble curve, and the fact that a lens is a ring rather than a filled ellipse.
// Drawing stays the caller's business; this is only what to draw it with.
//
// Nothing is imported here, and that is deliberate. `scaleOrdinal` and `schemeObservable10` were
// the only two, between them a dozen lines and ten strings — cheaper to carry than to put two
// packages into the lockfile of everybody who installs this for its geometry and never paints.

// The default colours, which are Observable 10. Not exported, and the only thing a caller ever
// needed them for was to see what they were replacing — `watercolor`'s `colors` option takes
// any list of any length, so there is nothing to extend or fall back to.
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

// The ground the washes are laid on. Paper rather than black, because they multiply against
// it and black would simply swallow them; every other panel stays dark.
export const PAPER = "#fbf8f1";

// Room for the paint to spread past the shape it came from, or the filter clips it square.
//
// These are objectBoundingBox fractions, so each shape's filter region is its own bbox grown by
// 40% of its own width and height on every side. That matters to the app more than it does to
// the page: it fixes the exact rectangle a sprite has to be baked at. Pad by anything else and a
// sliver — where 40% of a few pixels is less than the wash wanders — comes out differently from
// the way this page draws it.
// The three numbers that make the mark. Here with the rest of the look, because they were the
// part that could still drift: four files each declared their own 18 / 0.08 / 3.5, so a tuning
// pass gave the gallery cards and the spinner a different medium from the portraits beside them.
export const WASH = {wobble: 18, grain: 0.08, strokeWidth: 3.5};

export const FILTER_REGION = {x: "-40%", y: "-40%", width: "180%", height: "180%"};

// A left and a right are the same feature seen twice, so the side is dropped before the
// colour is looked up and a pair comes out one colour. Handles both spellings a region arrives
// in: the camel case this library emits, and the l_/r_ the segmenter labels with — and the
// `#2` that marks which face a feature belongs to when there is more than one.
export function feature(region = "") {
  return (
    region
      .replace(/^[lr]_/, "")
      .replace(/^(left|right)(?=[A-Z])/, "")
      // `nose#2` is the second face's nose, and it is a nose. Without this the second person in
      // a photograph is painted in a palette of their own, which reads as two pictures that
      // happen to share a sheet of paper rather than one picture of two people.
      .replace(/#\d+$/, "")
      .toLowerCase()
  );
}

// Colour by feature, assigned in the order the features first appear. An ordinal scale rather
// than a table: nothing has to be listed, and a region the segmenter invents still gets a colour.
//
// A fresh scale per render, not one shared module-level scale. A shared one assigns by the order
// features were first seen in the life of the page, which is stable while one picture is on
// screen and is not stable at all in a grid of other people's portraits: the same hair would
// take whichever colour its card happened to load into. The cost of a fresh scale is that the
// order has to be fed in deliberately — see `domainOf`.
// A name it has not seen extends the order rather than falling back to grey, which is what
// `scaleOrdinal` did and what the `domain` argument exists to make unnecessary: pass the stored
// order and nothing is ever unknown, omit it and colours are handed out as features turn up.
export function makePalette(domain, colors = OBSERVABLE10) {
  const order = domain ? [...domain] : [];
  return (name) => {
    let i = order.indexOf(name);
    if (i < 0) i = order.push(name) - 1;
    return colors[i % colors.length];
  };
}

// The order the colours get handed out in, as data. Store this next to a picture and it keeps
// its colours wherever it is drawn again.
export function domainOf(shapes) {
  const seen = [];
  for (const shape of shapes) {
    const name = feature(shape.region);
    if (!seen.includes(name)) seen.push(name);
  }
  return seen;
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

// How a shape is drawn, independent of who draws it: an element name and its attributes.
//
// Returned as data rather than as markup so `d3-selection` can set the attributes one by one
// and the app can serialize them into a string, without either having to know what the other
// does about rotation, bands, or the difference between a circle and a lens.
/**
 * Whether a shape carries the fields its own `type` needs.
 *
 * Worth having because `pieces` can arrive from a public insert, and a malformed one throws
 * inside render rather than drawing wrongly: `shape.points.map` on a polygon with no points,
 * `region.replace` on a region that is not a string.
 */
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
        // Radians in the geometry, degrees in SVG. Rotated about its own centre, which also
        // establishes the frame the wash is displaced in.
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

// The whole picture, in one call. The only export here that touches the DOM, and the last one
// added: everything above it is data because six callers in this repository assemble the washes
// six different ways — React elements, a serialized string per piece to rasterize, one ad-hoc
// shape for the spinner, `d3-selection` against a live document — and a function returning an
// `<svg>` serves none of them. It is here because none of that is a stranger's problem. They
// have `pieces` and want the picture, and the twelve exports above are the long way round.
//
// Returns a detached `SVGSVGElement`: append it, or serialize it with `XMLSerializer`. Nothing
// is read from the document but `createElementNS`, so a `document` can be passed in instead and
// this runs under jsdom.
export function watercolor(
  shapes = [],
  {
    width,
    height,
    background = PAPER,
    colors = OBSERVABLE10,
    // The order colours are handed out in, from `domainOf`. Stored beside a picture it keeps
    // its colours wherever it is drawn again. `palette` is for a caller who has built one
    // already — a page with its own scale — and overrides both.
    domain,
    palette,
    wobble = WASH.wobble,
    grain = WASH.grain,
    strokeWidth = WASH.strokeWidth,
    // Room around the picture. Separation can push a piece past the edge of the frame it was
    // measured in, and a wash wanders further still, so an edge shape is cut off square at 0.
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

  // Ids have to be unique across the page, not just within this call: two pictures in one
  // document and the second one's shapes would reach for the first one's filters.
  const mark = `facet${count++}`;
  const pieces = shapes.filter(isDrawable);
  const paint = palette ?? makePalette(domain ?? domainOf(pieces), colors);
  const box = [-pad, -pad, width + pad * 2, height + pad * 2];

  const svg = el("svg", {xmlns: NS, width: box[2], height: box[3], viewBox: box.join(" ")});
  const defs = el("defs");
  svg.append(defs);
  // Paper rather than nothing, because the washes multiply: over transparency, or over a dark
  // page, there is nothing for them to deepen against.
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
