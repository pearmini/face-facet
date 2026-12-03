import {createElement} from "react";
import {Link} from "react-router-dom";
import Bar from "./Bar.jsx";
import Watercolor from "./Watercolor.jsx";
import steps from "./steps.json";
import photo from "./assets/pair.jpg";
import {WASH, colorOf, isDrawable, makePalette, shapeNode} from "../../shared/watercolor.js";
import "./App.css";

const palette = makePalette(steps.paletteDomain);

// React wants `strokeWidth` where SVG says `stroke-width`. Watercolor.jsx converts the same way
// and for the same reason; this page needs it for the two stages that are drawn as line work and
// never reach that component.
function reactAttributes(attributes) {
  return Object.fromEntries(
    Object.entries(attributes).map(([key, value]) => [key.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), value]),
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
    <svg viewBox={`0 0 ${steps.width} ${steps.height}`} className="step__art" aria-hidden="true">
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
    </svg>
  );
}

// The pieces as the library hands them over: filled, and in one colour, because colour is not
// among the things it returns. Drawn in the palette it looked almost exactly like the painted
// step beside it — same shapes, same hues, a little grain between them — which read as the page
// repeating itself rather than as the division it is meant to show. One ink here and the
// palette next door makes the step-five sentence visible instead of merely written down.
const INK = "#141414";

function Flat({shapes}) {
  return (
    <svg viewBox={`0 0 ${steps.width} ${steps.height}`} className="step__art" aria-hidden="true">
      {shapes.filter(isDrawable).map((shape, i) => {
        // `shapeNode` and nothing after it: a hollow lens is a ring because that function sets
        // its fill to none, and overriding the fill here filled the glasses in as two blobs.
        const {name, attributes} = shapeNode(shape, {fill: INK, strokeWidth: WASH.strokeWidth});
        return createElement(name, {key: i, ...reactAttributes(attributes)});
      })}
    </svg>
  );
}

// Five steps, each one picture and a few sentences. The pipeline has more stages than this and
// the dev page shows all of them; a visitor wants the shape of the idea, so two pairs are merged
// — tracing into the lobes it feeds, and the choice of corners into the shuffle that follows it.
const STEPS = [
  {
    title: "A photograph goes in",
    art: <img className="step__art" src={photo} alt="" />,
    body: (
      <>
        <p>
          Two neural networks look at the picture in your browser: one finds the face, the other
          labels every pixel as hair, skin, clothing, neck or background. Between them they
          produce outlines: the edge of every region, traced to the half pixel. For this
          photograph that is {steps.counts.coordinates.toLocaleString("en-US")} coordinates — a
          lot of numbers, and no pixels.
        </p>
        <p className="step__aside">
          The photograph is never uploaded, stored or sent anywhere, at any size. It is measured
          where it was taken and thrown away. Only the outlines go any further, which is why a
          portrait here can be redrawn without one.
        </p>
      </>
    ),
  },
  {
    title: "Each region is broken into lobes",
    art: <Outlines shapes={steps.lobes} width={3} />,
    body: (
      <>
        <p>
          A head of hair is one region, and it is rarely one shape: it falls on both sides of a
          face, around a collar, behind an ear. So a region is cut up along its own dents until
          each part is close to convex. The {steps.counts.traced} traced here — hair, neck and
          coat — come apart into {steps.counts.tracedLobes}.
        </p>
        <p className="step__aside">
          Eyes, noses and mouths are not cut up: they arrive from the landmarker already drawn,
          as circles and ellipses, and pass straight through. That is {steps.lobes.length} lobes
          in all, from {steps.counts.regions} regions. Two faces in one frame are no different —
          the segmenter labels the whole picture at once, so both heads of hair arrive as one
          region and come apart the same way.
        </p>
      </>
    ),
  },
  {
    title: "Each lobe becomes a few corners, then makes room",
    art: <Outlines shapes={steps.shapes} width={4} />,
    body: (
      <>
        <p>
          A lobe traced from a photograph has hundreds of points. It is redrawn with three or
          four corners where that is possible, chosen for how much of the lobe they cover rather than how closely they follow
          its edge — which is what makes the result read as a drawing rather than a tracing.
        </p>
        <p>
          Then the shapes give way to one another until a seam opens between every pair of
          neighbours. Giving way costs area, and a shape worn down past a size floor is dropped
          rather than drawn as a crumb — which is how {steps.lobes.length} lobes end as
          {" "}{steps.shapes.length} shapes, each standing a little clear of the next.
        </p>
      </>
    ),
  },
  {
    title: "Every shape is cut into pieces",
    art: <Flat shapes={steps.pieces} />,
    body: (
      <>
        <p>
          Each shape is carved into triangles and four-sided pieces, and a gap is opened along
          every cut — so the paper shows through the face rather than only around it. Eyes,
          nose, mouth and lenses are left whole and drawn as themselves. One colour here,
          because colour is not one of the things the library returns.
        </p>
        <p className="step__aside">
          This is where the library stops: {steps.pieces.length} pieces of plain geometry.
          Everything since the first step has been arithmetic — the models ran once, and the
          same outlines give the same pieces on any machine, which is how a picture here can be
          replayed without the photograph it came from.
        </p>
      </>
    ),
  },
  {
    title: "And then it is painted",
    art: <Watercolor card={steps} id="about" className="step__art" fit="xMidYMid meet" />,
    body: (
      <p>
        The washes, the grain and the colours are this page's doing, not the library's — it
        returns geometry and nothing else. The same pieces would take ink, embroidery or a
        plotter just as well.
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
            A photograph goes in and a few dozen flat shapes come out. Here is the whole of it,
            on one picture, in five steps.
          </p>
          <ol className="steps">
            {STEPS.map((step, i) => (
              <li className="step" key={step.title}>
                <div className="step__frame">{step.art}</div>
                <div className="step__text">
                  <h2 className="step__title">
                    <span className="step__number">{i + 1}</span>
                    {step.title}
                  </h2>
                  {step.body}
                </div>
              </li>
            ))}
          </ol>
          <p className="about__footer">
            The photograph above is from{" "}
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
