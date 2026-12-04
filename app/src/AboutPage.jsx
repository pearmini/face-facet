import {createElement} from "react";
import {Link} from "react-router-dom";
import Bar from "./Bar.jsx";
import Watercolor from "./Watercolor.jsx";
import steps from "./steps.json";
import photo from "./assets/pair.jpg";
import {scaleOrdinal} from "d3-scale";
import {schemeDark2} from "d3-scale-chromatic";
import {feature, isDrawable, shapeNode} from "../../shared/watercolor.js";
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
const labels = scaleOrdinal(schemeDark2).domain(steps.paletteDomain);

const labelColor = (region) => labels(feature(region));

// React wants `strokeWidth` where SVG says `stroke-width`. Watercolor.jsx converts the same way
// and for the same reason; this page needs it for the two stages that are drawn as line work and
// never reach that component.
function reactAttributes(attributes) {
  return Object.fromEntries(
    Object.entries(attributes).map(([key, value]) => [key.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), value]),
  );
}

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
      {/* The eyes, noses and mouths, which are not segmented and not traced: the landmarker
          hands them over already drawn, as circles and ellipses, and they pass through every
          stage below untouched. They are here because the step is named for extracting them
          and a picture without them would be a head with no face in it. */}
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
const FEATURES = steps.lobes.filter((shape) => shape.feature);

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

const STEPS = [
  {
    title: "Pick a photograph",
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
    art: <img className="step__art" src={photo} alt="" />,
  },
  {
    title: "Segmentation and feature extraction",
    art: <Traced masks={steps.masks} features={FEATURES} />,
  },
  {
    title: "Extract outlines from masks",
    art: <Traced masks={steps.masks} features={FEATURES} stroke={4} />,
  },
  {
    title: "Simplify the outlines",
    art: <Outlines shapes={steps.lobes} width={5} />,
  },
  {
    title: "Split into pieces, without overlap",
    art: <Flat shapes={steps.pieces} />,
  },
  {
    title: "Apply watercolor style",
    art: <Watercolor card={steps} id="about" className="step__art" fit="xMidYMid meet" viewBox={padded(steps.width, steps.height)} />,
  },
];

export default function AboutPage() {
  return (
    <div className="app app--scroll">
      <Bar
        right={
          <Link className="bar__link" to="/gallery">
            Gallery
          </Link>
        }
      />
      <main className="sheet">
        <div className="about">
          {/* No heading and no standfirst. The bar already says where you are, and the six
              pictures say the rest; a title above them was a label on a label. */}
          <ol className="steps">
            {STEPS.map((step, i) => (
              <li className="step" key={step.title}>
                <h2 className="step__title">
                  <span className="step__number">{ROMAN[i] ?? i + 1}.</span>
                  {/* One element, not a bare string: the heading is a flex row, so a title
                      containing markup would split into an item per node and take the row's
                      gap between its own words. */}
                  <span className="step__label">{step.heading ?? step.title}</span>
                </h2>
                <div className="step__frame">{step.art}</div>
              </li>
            ))}
          </ol>
        </div>
      </main>
    </div>
  );
}
