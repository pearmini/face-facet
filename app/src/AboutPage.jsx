import {createElement} from "react";
import {Link} from "react-router-dom";
import Bar from "./Bar.jsx";
import {useShowMode} from "./hooks/useShowMode.js";
import Watercolor from "./Watercolor.jsx";
import steps from "./steps.json";
import photo from "./assets/pair.jpg";
import {scaleOrdinal} from "d3-scale";
import {schemeDark2} from "d3-scale-chromatic";
import {feature, isDrawable, shapeNode} from "../../shared/watercolor.js";
import {reactAttributes} from "./lib/reactAttributes.js";
import "./App.css";

const PEXELS = "https://www.pexels.com/photo/two-women-smiling-3225723/";

// The palette for every card before the paint.
//
// They were drawn in the painting's own colours, which made them look like early drafts of the
// last card rather than like a different kind of thing — and it quietly implied that the labels
// pick the colours, when the last card's own title says the colour is this page's doing. Dark2
// against Observable10 is far enough apart to tell at a glance: hair goes teal where it ends up
// blue, the coat purple where it ends up coral.
//
// All three analysis cards, not only the two mask ones. Cards three and four are the same
// outline at two levels of detail, so a palette change between them read as a change in the
// thing rather than in the drawing of it. The watercolour scale now appears exactly once, on
// the card that says it is applying it, and the two scales share a domain so a region keeps one
// colour the whole way down.
//
// `.unknown` rather than the default. An ordinal scale with no unknown value extends its own
// domain on a miss, so one region absent from the baked list would both mutate a module-level
// scale and, past Dark2's eight colours, come back wearing another region's. Every key in the
// baked geometry is in the domain today; this is so that staying true is not a coincidence.
const labels = scaleOrdinal(schemeDark2).domain(steps.paletteDomain).unknown("#8a8a8a");

const labelColor = (region) => labels(feature(region));

// Room around the drawing, in the picture's own units.
//
// Separation pushes shapes outward and the traced hair runs off the top of the frame to begin
// with, so at the photograph's exact bounds the line work was cut off against the card edge —
// most visibly on the coat, which left the frame on the left and came back at the bottom.
//
// Taken as a fraction of each side rather than a flat number of pixels, so the padded box keeps
// the photograph's proportions exactly and the drawing does not letterbox inside a frame whose
// `aspect-ratio` is still 900 / 735.
const PAD = 0.05;

export const padded = (width, height) =>
  [-width * PAD, -height * PAD, width * (1 + 2 * PAD), height * (1 + 2 * PAD)].join(" ");

function Frame({children}) {
  return (
    <svg viewBox={padded(steps.width, steps.height)} className="step__art" aria-hidden="true">
      {children}
    </svg>
  );
}

// The photograph, through the same padded box as every drawing beside it.
//
// As a plain `<img>` filling the frame it was drawn at 1/1 while the five drawings were drawn
// at 1/1.1, so the first card's heads were a tenth larger than the heads in the card next to
// it — the one comparison the page most wants the eye to make. An `<image>` inside `Frame` is
// the same arithmetic by construction rather than a second copy of it that has to be kept in
// step by hand.
function Photograph() {
  return (
    <Frame>
      <image href={photo} x={0} y={0} width={steps.width} height={steps.height} />
    </Frame>
  );
}

/**
 * The traced regions, filled as silhouettes or stroked as outlines.
 *
 * Two steps of the page are this one component twice over, and that is the point of them: what
 * the segmenter labelled, and then the edge of that label, which is all the library keeps. The
 * same numbers drawn two ways is a more honest picture of the step than two drawings would be.
 *
 * Both are drawn from the rings the tracer kept rather than from the mask itself. The mask is
 * megabytes of per-pixel labels and is thrown away in the browser the moment it has been traced,
 * so it is the one thing on this page that genuinely could not be shipped; at this size its edge
 * is the same picture. The fill is therefore a depiction of the labels, not the labels.
 *
 * `evenodd`, because the holes are the point. The face is a hole in the hair, and that void is
 * why the finished portrait reads as a face at all despite nothing ever drawing one.
 */
function Traced({masks, features, stroke = 0}) {
  return (
    <Frame>
      {masks.map((entry) => (
        <path
          key={entry.region}
          d={entry.parts
            .flat()
            .map((ring) => `M${ring.map(([x, y]) => `${x},${y}`).join("L")}Z`)
            .join("")}
          fill={stroke ? "none" : labelColor(entry.region)}
          fillRule="evenodd"
          stroke={stroke ? labelColor(entry.region) : undefined}
          strokeWidth={stroke || undefined}
        />
      ))}
      {/* The eyes, noses and mouths: the landmarker hands these over already drawn, as circles
          and ellipses, and they pass through every stage below untouched. They are here
          because the step is named for extracting them and a picture without them would be a
          head with no face in it.

          Not the lenses, though they are features too. Glasses come from the segmenter like
          the hair does, so they are already among the masks above, and drawing them from both
          sources painted every lens twice — once as its traced ring and once as the ellipse
          fitted to that ring much later, which is not a thing these two cards have reached. */}
      {features.filter(isDrawable).map((shape, i) => {
        const paint = labelColor(shape.region);
        const {name, attributes} = shapeNode(shape, {fill: paint, strokeWidth: stroke || 2});
        return createElement(name, {
          key: `feature-${i}`,
          ...reactAttributes(attributes),
          ...(stroke ? {fill: "none", stroke: paint, strokeWidth: shape.thickness ?? stroke} : {}),
        });
      })}
    </Frame>
  );
}

/**
 * A stage drawn as line work: the outline of every shape, in the colour that shape will end up.
 *
 * `shapeNode` fills a polygon and strokes it in one colour, which is right for a finished piece
 * and wrong here — these steps are about where the boundaries fell, so the fill is dropped and
 * the stroke is what is left. Still routed through `shapeNode` rather than written out again,
 * because the circle/ellipse/polygon ladder has four callers already and no fifth copy of it.
 */
function Outlines({shapes, width}) {
  return (
    <Frame>
      {shapes.filter(isDrawable).map((shape, i) => {
        const paint = labelColor(shape.region);
        const {name, attributes} = shapeNode(shape, {fill: paint, strokeWidth: width});
        return createElement(name, {
          key: i,
          ...reactAttributes(attributes),
          fill: "none",
          stroke: paint,
          strokeWidth: width,
        });
      })}
    </Frame>
  );
}

// The geometry the library actually returns: every shape carved into pieces, every cut opened
// into a seam, nothing overlapping anything. One ink, because colour is not among the things it
// returns — drawn in the palette this was almost exactly the painted card beside it, same shapes
// and same hues, which read as the page repeating itself rather than as the division it shows.
const INK = "#141414";

function Flat({shapes}) {
  return (
    <Frame>
      {shapes.filter(isDrawable).map((shape, i) => {
        // `shapeNode` and nothing after it: a hollow lens is a ring because that function sets
        // its fill to none, and overriding the fill here filled the glasses in as two blobs.
        const {name, attributes} = shapeNode(shape, {fill: INK, strokeWidth: 2});
        return createElement(name, {key: i, ...reactAttributes(attributes)});
      })}
    </Frame>
  );
}

// The landmarker's own shapes, lifted off the first stage that carries them. They are identical
// at every stage, so which one they are read from does not matter.
//
// Minus anything the segmenter also labels, which is the lenses: those arrive in `masks` and
// would otherwise be drawn a second time, as the fitted ellipse on top of its own ring. The
// test is what the region is rather than what it is called, so a segmenter that one day labels
// something else the landmarker also reports needs no change here.
//
// `feature()` rather than the exact name, which is deliberate and is worth the paragraph.
//
// On this fixture the segmenter found three lens blobs, not four: `rightGlass#2` has no rings
// at all. The fourth lens is mirrored across from its pair by `pairLenses`, and that runs in
// `shapes.js` — below the determinism line, inside `facePieces`. So cards two and three draw
// three lenses and cards four to six draw four, and that is not an inconsistency to fix: it is
// the page showing a lens that does not exist yet at the stage it is describing. Matching the
// exact name would leak that mirrored ellipse into the segmentation cards, where it would be
// the one shape on them the segmenter never produced.
const TRACED_FEATURES = new Set(steps.masks.map((entry) => feature(entry.region)));

const FEATURES = steps.lobes.filter((shape) => shape.feature && !TRACED_FEATURES.has(feature(shape.region)));

// Six cards, each a title and a picture, and nothing else. The pipeline has more stages than
// this and the dev page shows all of them; a visitor wants the shape of the idea, so the two
// stages between a simplified outline and a finished piece — covering a lobe with three or four
// corners, then shuffling those covers apart until a seam opens — are left to card five, which
// shows what they produced rather than them happening.
//
// Card four is `stages.lobes` and not `stages.shapes`, which is what makes "simplify" the right
// word for it: those rings are the traced edge at `ROUGH_POINTS`, 32 points apiece, so the card
// before it and this one are the same outline at two levels of detail.
//
// No captions, by the same argument that took the two notes out from under the grid: the six
// pictures are the explanation and a title is enough to say which stage each one is. Prose
// beside them was read instead of them.
// Roman, and written out rather than computed: six is the whole range this page will ever
// need, and a general converter for it would be more code than the six strings it returns.
// Falls back to the arabic number if a seventh step is ever added, so the page does not quietly
// start numbering from one again.
const ROMAN = ["I", "II", "III", "IV", "V", "VI"];

// What each card is, for somebody who cannot see it.
//
// The pictures are the whole page — there is no prose under them to fall back on — so without
// these the page is six titles and nothing else. The description is of the drawing rather than
// of the step, since the title already says what the step is.
const STEPS = [
  {
    title: "Pick a photograph",
    alt: "A photograph of two young women side by side against trees, one in dark-rimmed glasses and a denim jacket, one in thin gold glasses.",
    // The only credit on the page, and it is a word rather than the picture. Wrapping the
    // photograph itself gave a link that looked exactly like a picture: nothing said it could
    // be clicked, and the first thing anyone asked about it was whether it was a link at all.
    // A word that is underlined does not have that problem.
    heading: (
      <>
        Pick a{" "}
        <a className="step__link" href={PEXELS} target="_blank" rel="noopener noreferrer">
          photograph
        </a>
      </>
    ),
    art: <Photograph />,
  },
  {
    title: "Segmentation and feature extraction",
    alt: "The same two people as flat silhouettes: teal hair, orange necks, one purple field of clothing behind them both, with small circles and ellipses marking the irises, noses, mouths and lenses.",
    art: <Traced masks={steps.masks} features={FEATURES} />,
  },
  {
    title: "Extract outlines from masks",
    alt: "The same shapes again, now drawn only as thin outlines, so the silhouettes are hollow.",
    art: <Traced masks={steps.masks} features={FEATURES} stroke={4} />,
  },
  {
    title: "Simplify the outlines",
    alt: "The same outlines reduced to a few dozen long straight edges, the hair now a handful of angular lobes.",
    art: <Outlines shapes={steps.lobes} width={5} />,
  },
  {
    title: "Split into pieces, without overlap",
    alt: "Two dozen separate flat pieces in a single black ink — triangles and wedges with a white gap between each one — still reading as two heads and two shoulders.",
    art: <Flat shapes={steps.pieces} />,
  },
  {
    title: "Apply watercolor style",
    alt: "The same pieces painted: blue hair, coral clothing, yellow and pink features, each shape washed with a watercolour texture.",
    art: (
      <Watercolor
        card={steps}
        id="about"
        className="step__art"
        fit="xMidYMid meet"
        viewBox={padded(steps.width, steps.height)}
      />
    ),
  },
];

export default function AboutPage() {
  const {to} = useShowMode();
  return (
    <div className="app app--scroll">
      <Bar
        right={
          <>
            <Link className="bar__link" to={to("/gallery")}>
              Gallery
            </Link>
            <Link className="bar__link bar__link--go" to={to("/")}>
              Make your own
            </Link>
          </>
        }
      />
      <main className="sheet">
        <div className="about">
          {/* No heading and no standfirst. The bar already says where you are, and the six
              pictures say the rest; a title above them was a label on a label. */}
          <ol className="steps" style={{"--step-ratio": `${steps.width} / ${steps.height}`}}>
            {STEPS.map((step, i) => (
              <li className="step" key={step.title}>
                <h2 className="step__title">
                  <span className="step__number">{ROMAN[i] ?? i + 1}.</span>
                  {/* One element, not a bare string: the heading is a flex row, so a title
                      containing markup would split into an item per node and take the row's
                      gap between its own words. */}
                  <span className="step__label">{step.heading ?? step.title}</span>
                </h2>
                {/* The label belongs here rather than on each `<svg>`: `Frame` is used twice
                    by one card in two of the six, and the picture is one picture. */}
                <div className="step__frame" role="img" aria-label={step.alt}>
                  {step.art}
                </div>
              </li>
            ))}
          </ol>
        </div>
      </main>
    </div>
  );
}
