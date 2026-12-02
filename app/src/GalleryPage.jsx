import {createElement, useCallback, useEffect, useRef, useState} from "react";
import {Link} from "react-router-dom";
import Bar from "./Bar.jsx";
import examples from "./examples.json";
import {deleteFacet, listFacets} from "./lib/galleryApi.js";
import {isGalleryConfigured} from "./lib/supabase.js";
import Spinner from "./Spinner.jsx";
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
import "./App.css";

// A card, painted from the pieces that were stored.
//
// The same washes the portraits themselves are painted in, from the same module rather than a
// copy of it — a grid of flat polygons was a different picture from the one behind it, which
// made the gallery look like a plan of the work instead of the work.
//
// Drawing from `pieces` rather than from a saved image means there is no snapshot to take,
// nothing to upload, and nothing to go stale if the renderer changes.
function Card({card, id}) {
  const palette = makePalette(Array.isArray(card.paletteDomain) ? card.paletteDomain : undefined);
  // Anyone can insert a row, and this is the query every visitor runs. A piece missing the
  // fields for its own type used to throw during render, which blanked the entire grid — the
  // ten built-in examples included — over one bad row. Skipped instead.
  const pieces = Array.isArray(card.pieces) ? card.pieces.filter(isDrawable) : [];
  return (
    <svg
      viewBox={`0 0 ${card.width > 0 ? card.width : 1} ${card.height > 0 ? card.height : 1}`}
      /* `slice` is SVG's `object-fit: cover`: fill the square and crop the overflow, rather
         than the default `meet`, which letterboxes and leaves bands of paper. Anchored to the
         TOP rather than the middle, because a face sits in the upper part of a portrait — a
         centred crop takes the hat and the crown of the head, while a top-anchored one takes
         the shoulders, which cost nothing. */
      preserveAspectRatio="xMidYMin slice"
      className="card__art"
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
            {createElement(name, {...attributes, filter: `url(#${id}-wash${i})`})}
          </g>
        );
      })}
    </svg>
  );
}

function Cell({card, id, to, onRemove}) {
  return (
    <li className="card">
      {/* Named, so a screen reader hears "Open the Veil portrait" rather than ten identical
          links, and so hovering a card tells you what it is. */}
      <Link to={to} className="card__link" aria-label={`Open the ${card.label ?? "saved"} portrait`} title={card.label}>
        <Card card={card} id={id} />
      </Link>
      {onRemove && (
        <button type="button" className="card__remove" onClick={onRemove} aria-label="Remove this portrait">
          ×
        </button>
      )}
    </li>
  );
}

export default function GalleryPage() {
  const [cards, setCards] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [done, setDone] = useState(!isGalleryConfigured());
  const [error, setError] = useState(null);
  // Nothing is drawn until the first page of saved portraits has arrived, because the examples
  // and the saved ones share one grid and the saved ones come first. Drawing the examples
  // straight away and prepending to them later is what made the whole grid jump sideways the
  // moment the request landed. With no gallery configured there is nothing to wait for.
  const [settled, setSettled] = useState(!isGalleryConfigured());
  const loading = useRef(false);
  const sentinel = useRef(null);

  const more = useCallback(async () => {
    if (loading.current || done) return;
    loading.current = true;
    try {
      const page = await listFacets({before: cursor});
      setCards((previous) => [...previous, ...page.cards]);
      setCursor(page.cursor);
      setDone(page.done);
    } catch (e) {
      setError(e.message);
      setDone(true);
    } finally {
      loading.current = false;
      setSettled(true);
    }
  }, [cursor, done]);

  useEffect(() => {
    void more();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A page at a time as the bottom comes into view, rather than every row at once.
  useEffect(() => {
    const node = sentinel.current;
    if (!node || done) return undefined;
    const observer = new IntersectionObserver((entries) => entries[0].isIntersecting && void more());
    observer.observe(node);
    return () => observer.disconnect();
  }, [more, done]);

  const remove = async (card) => {
    if (!window.confirm("Remove this portrait from the gallery?")) return;
    try {
      await deleteFacet(card.id);
      setCards((c) => c.filter((x) => x.id !== card.id));
    } catch (e) {
      window.alert(`Could not remove it: ${e.message}`);
    }
  };

  return (
    <div className="app app--scroll">
      <Bar
        right={
          <Link className="bar__link" to="/">
            Back
          </Link>
        }
      />
      <main className="sheet">
        {error && <p className="notice">{error}</p>}

        {!settled ? (
          <div className="sheet__waiting">
            <Spinner label="Loading the gallery" />
          </div>
        ) : (
          <>
            {/* One grid. Portraits people added come first, then the ten that ship with the
                app so the page is never an empty room — and so it works with no backend at
                all, which is how it runs until a Supabase project is set up. */}
            <ul className="grid">
              {cards.map((card) => (
                <Cell
                  key={card.id}
                  id={card.id}
                  card={card}
                  to={`/facet/${card.id}`}
                  onRemove={card.mine ? () => remove(card) : undefined}
                />
              ))}
              {examples.map((example) => (
                <Cell key={example.name} id={example.name} card={example} to={`/facet/${example.name}`} />
              ))}
            </ul>
            {isGalleryConfigured() && <div ref={sentinel} className="sentinel" />}
          </>
        )}
      </main>
    </div>
  );
}
