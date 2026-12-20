import {createElement} from "react";
import {
  FILTER_REGION,
  WASH,
  isDrawable,
  colorOf,
  makePalette,
  paperFilterMarkup,
  reachOf,
  shapeNode,
  washFilterMarkup,
} from "../../shared/watercolor.js";
import {reactAttributes} from "./lib/reactAttributes.js";

/**
 * A finished picture, painted from the pieces that were stored.
 *
 * The same washes the portraits themselves are painted in, from the same module rather than a
 * copy of it — a grid of flat polygons was a different picture from the one behind it, which
 * made the gallery look like a plan of the work instead of the work.
 *
 * The gallery now shows a stored thumbnail where a row has one, because painting ninety of
 * these at once was 1,742 turbulence filters in every visitor's browser. This is still what
 * paints the bundled examples, every row written before that column existed, and any row whose
 * upload failed — and it is still the definition: a thumbnail is a picture OF this, made by
 * handing the same `pieces` to `watercolor()`, which is why the two cannot disagree.
 *
 * Lifted out of GalleryPage when the "How it works" page needed the last step painted the same
 * way the gallery paints a card. Its own comment there already said why a second copy would be
 * wrong — "writing the circle/ellipse/polygon ladder out again here was a third copy, and the
 * one nothing checked" — and a fourth was about to be written.
 *
 * `className`, `fit` and `viewBox` are the only things the gallery had hard-coded that another
 * caller needs differently: a card crops to a square, while a step on a page is shown whole and
 * wants room around it so that separation pushing a piece past the picture's edge does not cut
 * it off against the frame.
 */
export default function Watercolor({card, id, className = "card__art", fit = "xMidYMin slice", viewBox}) {
  const palette = makePalette(Array.isArray(card.paletteDomain) ? card.paletteDomain : undefined);
  // Anyone can insert a row, and this is the query every visitor runs. A piece missing the
  // fields for its own type used to throw during render, which blanked the entire grid — the
  // ten built-in examples included — over one bad row. Skipped instead.
  const pieces = Array.isArray(card.pieces) ? card.pieces.filter(isDrawable) : [];
  return (
    <svg
      viewBox={viewBox ?? `0 0 ${card.width > 0 ? card.width : 1} ${card.height > 0 ? card.height : 1}`}
      /* `slice` is SVG's `object-fit: cover`: fill the square and crop the overflow, rather
         than the default `meet`, which letterboxes and leaves bands of paper. Anchored to the
         TOP rather than the middle, because a face sits in the upper part of a portrait — a
         centred crop takes the hat and the crown of the head, while a top-anchored one takes
         the shoulders, which cost nothing. */
      preserveAspectRatio={fit}
      className={className}
      aria-hidden="true"
    >
      <defs>
        <filter
          id={`${id}-paper`}
          {...FILTER_REGION}
          dangerouslySetInnerHTML={{__html: paperFilterMarkup(WASH.grain)}}
        />
        {pieces.map((piece, i) => (
          <filter
            key={i}
            id={`${id}-wash${i}`}
            {...FILTER_REGION}
            dangerouslySetInnerHTML={{__html: washFilterMarkup(i, reachOf(piece, WASH.wobble))}}
          />
        ))}
      </defs>
      {pieces.map((piece, i) => {
        // The same shape-to-SVG mapping the dev page and the sprite baker use. Writing the
        // circle/ellipse/polygon ladder out again here was a third copy, and the one nothing
        // checked: `npm run sprites` compares the renderer against the sprites, not the grid.
        const {name, attributes} = shapeNode(piece, {
          fill: colorOf(piece, palette),
          strokeWidth: WASH.strokeWidth,
        });
        // Each piece in its own group, because multiply applies between groups and not within.
        return (
          <g key={i} filter={`url(#${id}-paper)`} style={{mixBlendMode: "multiply"}}>
            {createElement(name, {...reactAttributes(attributes), filter: `url(#${id}-wash${i})`})}
          </g>
        );
      })}
    </svg>
  );
}
