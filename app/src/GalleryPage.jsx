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

// SVG attribute names, as React wants them.
//
// `shapeNode` returns what SVG itself calls these — `stroke-width`, `stroke-linejoin` — which
// is right for the two consumers that are not React: the sprite baker serializes them into an
// SVG document, and the dev page hands them to `d3.attr`. Both would break on camelCase.
//
// React is the odd one out: it wants `strokeWidth`, and warns to the console for every single
// piece of every single card otherwise — a gallery of twenty portraits produced a few hundred
// lines of "Invalid DOM property". Converted here, at the one boundary that needs it, rather
// than changing what `shapeNode` says an SVG attribute is called.
function reactAttributes(attributes) {
  return Object.fromEntries(
    Object.entries(attributes).map(([key, value]) => [key.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), value]),
  );
}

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
            {createElement(name, {...reactAttributes(attributes), filter: `url(#${id}-wash${i})`})}
          </g>
        );
      })}
    </svg>
  );
}

function Cell({card, id, to, onRemove, ringed}) {
  return (
    // Named, so /gallery#facet-<id> can point at this card. The prefix is there because an id
    // has to start with a letter to be a valid fragment, and an example's id is its name while
    // a saved one's is a uuid.
    <li className={`card${ringed ? " card--ringed" : ""}`} id={`facet-${id}`}>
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
  // Only the community half waits. While the two shared one grid, with the saved portraits
  // first, nothing could be drawn until the request landed — anything drawn earlier was shoved
  // sideways when it did. In two sections the examples are above the fold and never move, so
  // they paint immediately and the section below fills in under them.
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

  // Which card to ring, read once from the address: /gallery#facet-<id>.
  //
  // A class rather than the `:target` pseudo-class, which is what this ought to be and does
  // not work here. A document's target element is resolved when the fragment is navigated to,
  // and at that moment the community cards are still a request away — an element that appears
  // later never becomes the target, so the ring simply never drew. Checked, rather than
  // assumed: `getComputedStyle` reported `outline-style: none` on the card it had scrolled to.
  const [ringed] = useState(() => window.location.hash.slice(1));

  // For the same reason, the scroll has to happen here: by the time the card exists the
  // browser has long since given up looking for it.
  //
  // Tried on mount and again when the first page of saved portraits lands, because the two
  // kinds of card arrive at different times. An example is in the document already, so
  // waiting for a network request that has nothing to do with it would hold up a link that
  // could have been answered immediately.
  //
  // Once only, which is what the ref is for: later pages arrive as you scroll, and re-running
  // this would keep yanking you back up to a card you have already seen.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!ringed || scrolled.current) return;
    const node = document.getElementById(ringed);
    if (!node) return;
    // `instant`, not `smooth`: a smooth scroll down a long gallery takes seconds, and the
    // whole point is to answer "did it go in?" immediately.
    node.scrollIntoView({block: "center", behavior: "instant"});
    scrolled.current = true;
  }, [settled, ringed]);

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

        {/* The ten that ship with the app, first and always. They need no backend, so this
            section is the whole page until a Supabase project is set up — and the page is
            never an empty room. */}
        <section className="section">
          <h2 className="section__title">Examples</h2>
          <ul className="grid">
            {examples.map((example) => (
              <Cell
                key={example.name}
                id={example.name}
                card={example}
                to={`/facet/${example.name}`}
                ringed={ringed === `facet-${example.name}`}
              />
            ))}
          </ul>
        </section>

        {/* What people added themselves. Its own section rather than the same grid, because
            the two are not the same claim: one is a set of faces chosen to show what this
            does, the other is whoever has been here. */}
        {isGalleryConfigured() && (
          <section className="section">
            <h2 className="section__title">From the community</h2>
            {!settled && (
              <div className="sheet__waiting">
                <Spinner label="Loading the gallery" />
              </div>
            )}
            {/* Said only when the request came back and came back empty. A failed one leaves
                `cards` empty too, and announcing that nobody has added a portrait because the
                request fell over tells somebody their own portrait is not there. The notice at
                the top of the page is what speaks in that case. */}
            {settled && !error && cards.length === 0 && <p className="hint">Nobody has added one yet.</p>}
            {cards.length > 0 && (
              <ul className="grid">
                {cards.map((card) => (
                  <Cell
                    key={card.id}
                    id={card.id}
                    card={card}
                    to={`/facet/${card.id}`}
                    ringed={ringed === `facet-${card.id}`}
                    onRemove={card.mine ? () => remove(card) : undefined}
                  />
                ))}
              </ul>
            )}
            <div ref={sentinel} className="sentinel" />
          </section>
        )}
      </main>
    </div>
  );
}
