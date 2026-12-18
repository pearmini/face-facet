import {FILTER_REGION, WASH, paperFilterMarkup, reachOf, washFilterMarkup} from "../../shared/watercolor.js";

// The wait, painted in the same medium as the picture it is waiting for.
//
// The same two filters every shape in a portrait wears, imported from the one module that
// defines them rather than copied: fractal noise displaces the edge so a ruled circle comes out
// as a drawn one, a blur through a steep alpha curve dries that back into a hard wet edge, and
// a finer noise multiplies over the top as paper grain.
//
// An ARC, not a ring. A full ring is rotationally symmetric, so spinning it is invisible — it
// would sit there looking like a static circle. The dash is what makes the motion legible.
//
// Rotated with a CSS transform on the <svg> itself, which matters: that transforms the rendered
// result rather than moving the shape through the noise field, so the texture turns rigidly
// with the arc instead of crawling over it the way it would inside SVG user space.

const SIZE = 56;
const RADIUS = 20;
const THICKNESS = 7;
// One colour, the blue the hair is painted in on the front page.
const INK = "#4269d0";

const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const REACH = reachOf({type: "circle", radius: RADIUS}, WASH.wobble);

// `className` rather than a size prop: everything about this is already in viewBox units, so a
// smaller one is a smaller box in CSS and nothing here changes. The in-button arc uses it.
export default function Spinner({label = "Working on your portrait", className = ""}) {
  return (
    <svg
      className={`spinner${className ? ` ${className}` : ""}`}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      role="status"
      aria-label={label}
    >
      <defs>
        <filter
          id="spinner-paper"
          {...FILTER_REGION}
          dangerouslySetInnerHTML={{__html: paperFilterMarkup(WASH.grain)}}
        />
        <filter id="spinner-wash" {...FILTER_REGION} dangerouslySetInnerHTML={{__html: washFilterMarkup(0, REACH)}} />
      </defs>
      <g filter="url(#spinner-paper)" style={{mixBlendMode: "multiply"}}>
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke={INK}
          strokeWidth={THICKNESS}
          strokeLinecap="round"
          strokeDasharray={`${CIRCUMFERENCE * 0.6} ${CIRCUMFERENCE * 0.4}`}
          filter="url(#spinner-wash)"
        />
      </g>
    </svg>
  );
}
