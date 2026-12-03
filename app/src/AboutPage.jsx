import {createElement} from "react";
import {Link} from "react-router-dom";
import Bar from "./Bar.jsx";
import Watercolor from "./Watercolor.jsx";
import steps from "./steps.json";
import photo from "./assets/pair.jpg";
import {WASH, colorOf, isDrawable, makePalette, shapeNode} from "../../shared/watercolor.js";
import "./App.css";

const palette = makePalette(steps.paletteDomain);

const regionColor = (region) => colorOf({region}, palette);

// React wants `strokeWidth` where SVG says `stroke-width`. Watercolor.jsx converts the same way
// and for the same reason; this page needs it for the two stages that are drawn as line work and
// never reach that component.
function reactAttributes(attributes) {
  return Object.fromEntries(
    Object.entries(attributes).map(([key, value]) => [key.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), value]),
  );
}

function Frame({children}) {
  return (
    <svg viewBox={`0 0 ${steps.width} ${steps.height}`} className="step__art" aria-hidden="true">
      {children}
    </svg>
  );
}

/**
 * What the segmenter saw: each labelled region as a filled silhouette.
 *
 * Drawn from the rings the tracer kept, not from the mask — the mask is megabytes of per-pixel
 * labels and is thrown away in the browser the moment it has been traced, so it is the one thing
 * on this page that genuinely could not be shipped. Its edge is the same picture at this size.
 *
 * `evenodd`, because the holes are the point. The face is a hole in the hair, and that void is
 * why the finished portrait reads as a face at all despite nothing ever drawing one.
 */
function Segmentation({masks}) {
  return (
    <Frame>
      {masks.map((entry) => (
        <path
          key={entry.region}
          d={entry.parts
            .flat()
            .map((ring) => `M${ring.map(([x, y]) => `${x},${y}`).join("L")}Z`)
            .join("")}
          fill={regionColor(entry.region)}
          fillRule="evenodd"
        />
      ))}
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
        const {name, attributes} = shapeNode(shape, {fill: colorOf(shape, palette), strokeWidth: width});
        return createElement(name, {
          key: i,
          ...reactAttributes(attributes),
          fill: "none",
          stroke: colorOf(shape, palette),
          strokeWidth: width,
        });
      })}
    </Frame>
  );
}

// The pieces as the library hands them over: filled, and in one colour, because colour is not
// among the things it returns. Drawn in the palette it looked almost exactly like the painted
// step beside it — same shapes, same hues, a little grain between them — which read as the page
// repeating itself rather than as the division it is meant to show. One ink here and the
// palette next door makes the last step's sentence visible instead of merely written down.
const INK = "#141414";

function Flat({shapes}) {
  return (
    <Frame>
      {shapes.filter(isDrawable).map((shape, i) => {
        // `shapeNode` and nothing after it: a hollow lens is a ring because that function sets
        // its fill to none, and overriding the fill here filled the glasses in as two blobs.
        const {name, attributes} = shapeNode(shape, {fill: INK, strokeWidth: WASH.strokeWidth});
        return createElement(name, {key: i, ...reactAttributes(attributes)});
      })}
    </Frame>
  );
}

// Six cards, each a title and a picture, and nothing else. The pipeline has more stages than
// this and the dev page shows all of them; a visitor wants the shape of the idea, so the choice
// of corners is merged into the shuffle that follows it.
//
// No captions, by the same argument that took the two notes out from under the grid: the six
// pictures are the explanation and a title is enough to say which stage each one is. Prose
// beside them was read instead of them.
const STEPS = [
  {
    title: "A photograph goes in",
    art: <img className="step__art" src={photo} alt="" />,
  },
  {
    title: "Every pixel gets a label",
    art: <Segmentation masks={steps.masks} />,
  },
  {
    title: "Each region breaks into lobes",
    art: <Outlines shapes={steps.lobes} width={5} />,
  },
  {
    title: "Each lobe becomes a few corners",
    art: <Outlines shapes={steps.shapes} width={6} />,
  },
  {
    title: "Every shape is cut into pieces",
    art: <Flat shapes={steps.pieces} />,
  },
  {
    title: "And then it is painted",
    art: <Watercolor card={steps} id="about" className="step__art" fit="xMidYMid meet" />,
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
          <h1 className="about__title">How it works</h1>
          <p className="about__lead">
            A portrait becomes flat shapes procedurally — no language model anywhere in it. Two
            small vision models find the face and label its parts, and everything after that is
            arithmetic. Here is the whole of it, on one picture, in six steps.
          </p>
          <ol className="steps">
            {STEPS.map((step, i) => (
              <li className="step" key={step.title}>
                <h2 className="step__title">
                  <span className="step__number">{i + 1}</span>
                  {step.title}
                </h2>
                <div className="step__frame">{step.art}</div>
              </li>
            ))}
          </ol>
          <p className="about__footer">
            The photograph is from{" "}
            <a href="https://www.pexels.com/photo/two-women-smiling-3225723/" target="_blank" rel="noopener noreferrer">
              Pexels
            </a>
            . Everything else on this page was drawn from it by the steps it describes.{" "}
            <Link to="/">Try it with your own</Link>.
          </p>
        </div>
      </main>
    </div>
  );
}
