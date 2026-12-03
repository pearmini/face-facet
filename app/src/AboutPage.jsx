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

// Six cards, each a title, a picture and two or three sentences. The pipeline has more stages
// than this and the dev page shows all of them; a visitor wants the shape of the idea, so the
// choice of corners is merged into the shuffle that follows it.
//
// The captions are deliberately short. Everything that would not fit — the privacy note, the
// determinism note — is below the grid as prose, where it can be read at length by whoever
// wants it and skipped by everyone else.
const STEPS = [
  {
    title: "A photograph goes in",
    art: <img className="step__art" src={photo} alt="" />,
    body: (
      <p>
        Two neural networks look at the picture in your browser: one finds the face, the other
        labels every pixel. Nothing is uploaded — the photograph is measured where it sits and
        thrown away.
      </p>
    ),
  },
  {
    title: "Every pixel gets a label",
    art: <Segmentation masks={steps.masks} />,
    body: (
      <p>
        Hair, neck, clothing, glasses, background. What survives is the edge of each label —
        {" "}{steps.counts.coordinates.toLocaleString("en-US")} coordinates and no pixels. The
        face is a hole, and stays one.
      </p>
    ),
  },
  {
    title: "Each region breaks into lobes",
    art: <Outlines shapes={steps.lobes} width={5} />,
    body: (
      <p>
        A head of hair is one region but rarely one shape: it falls both sides of a face, around
        a collar, behind an ear. Regions are cut along their own dents until each part is close
        to convex. The {steps.counts.traced} traced here become {steps.counts.tracedLobes} lobes.
      </p>
    ),
  },
  {
    title: "Each lobe becomes a few corners",
    art: <Outlines shapes={steps.shapes} width={6} />,
    body: (
      <p>
        Hundreds of traced points are redrawn with three or four, chosen for how much of the lobe
        they cover rather than how closely they follow it. Then the shapes give way to one another
        until a seam opens between neighbours, and {steps.lobes.length} lobes end as
        {" "}{steps.shapes.length} shapes.
      </p>
    ),
  },
  {
    title: "Every shape is cut into pieces",
    art: <Flat shapes={steps.pieces} />,
    body: (
      <p>
        Each shape is carved into triangles and four-sided pieces with a gap along every cut, so
        the paper shows through the face rather than only around it. One colour here, because
        colour is not one of the things the library returns.
      </p>
    ),
  },
  {
    title: "And then it is painted",
    art: <Watercolor card={steps} id="about" className="step__art" fit="xMidYMid meet" />,
    body: (
      <p>
        The washes, the grain and the colours are this page's doing, not the library's — it
        returns {steps.pieces.length} pieces of geometry and nothing else. The same pieces would
        take ink, embroidery or a plotter just as well.
      </p>
    ),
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
            A photograph goes in and a couple of dozen flat shapes come out. Here is the whole of
            it, on one picture, in six steps.
          </p>
          <ol className="steps">
            {STEPS.map((step, i) => (
              <li className="step" key={step.title}>
                <h2 className="step__title">
                  <span className="step__number">{i + 1}</span>
                  {step.title}
                </h2>
                <div className="step__frame">{step.art}</div>
                <div className="step__text">{step.body}</div>
              </li>
            ))}
          </ol>
          <div className="about__notes">
            <section>
              <h2 className="about__note-title">The photograph never leaves the page</h2>
              <p>
                Both models run in your browser. The picture is never uploaded, stored or sent
                anywhere, at any size — it is measured where it was taken and thrown away, and
                only the outlines go any further. That is why a portrait in the gallery can be
                redrawn without one.
              </p>
            </section>
            <section>
              <h2 className="about__note-title">Everything after the first step is arithmetic</h2>
              <p>
                The models run once. From the outlines down it is plain arithmetic on plain
                numbers, so the same outlines give the same {steps.pieces.length} pieces on any
                machine, in any browser, years later. It is also why a bug can be reported as a
                set of outlines rather than as a photograph, and fixed by replaying it.
              </p>
            </section>
          </div>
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
