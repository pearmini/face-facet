import {useCallback, useEffect, useRef, useState} from "react";
import {Link} from "react-router-dom";
import Bar from "./Bar.jsx";
import examples from "./examples.json";
import {deleteFacet, listFacets} from "./lib/facetsApi.js";
import {isArchiveConfigured} from "./lib/supabase.js";
import {
  FILTER_REGION,
  colorOf,
  makePalette,
  paperFilterMarkup,
  reachOf,
  washFilterMarkup,
} from "../../shared/watercolor.js";
import "./App.css";

// A card, painted from the pieces that were stored.
//
// The same washes the portraits themselves are painted in, from the same module rather than a
// copy of it — a grid of flat polygons was a different picture from the one behind it, which
// made the archive look like a plan of the work instead of the work.
//
// Drawing from `pieces` rather than from a saved image means there is no snapshot to take,
// nothing to upload, and nothing to go stale if the renderer changes.
const GRAIN = 0.08;
const WOBBLE = 18;
const STROKE = 3.5;

function Card({card, id}) {
  const palette = makePalette(card.paletteDomain ?? undefined);
  return (
    <svg
      viewBox={`0 0 ${card.width} ${card.height}`}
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
        <filter id={`${id}-paper`} {...FILTER_REGION} dangerouslySetInnerHTML={{__html: paperFilterMarkup(GRAIN)}} />
        {card.pieces.map((piece, i) => (
          <filter
            key={i}
            id={`${id}-wash${i}`}
            {...FILTER_REGION}
            dangerouslySetInnerHTML={{__html: washFilterMarkup(i, reachOf(piece, WOBBLE))}}
          />
        ))}
      </defs>
      {card.pieces.map((piece, i) => {
        const fill = colorOf(piece, palette);
        const band = piece.thickness;
        const paint = {
          fill: band ? "none" : fill,
          stroke: fill,
          strokeWidth: band ?? STROKE,
          strokeLinejoin: "round",
          filter: `url(#${id}-wash${i})`,
        };
        const node =
          piece.type === "circle" ? (
            <circle cx={piece.cx} cy={piece.cy} r={piece.radius} {...paint} />
          ) : piece.type === "ellipse" ? (
            <ellipse
              cx={piece.cx}
              cy={piece.cy}
              rx={piece.rx}
              ry={piece.ry}
              transform={`rotate(${(piece.rotate * 180) / Math.PI} ${piece.cx} ${piece.cy})`}
              {...paint}
            />
          ) : (
            <polygon points={piece.points.map((p) => p.join(",")).join(" ")} {...paint} />
          );
        // Each piece in its own group, because multiply applies between groups and not within.
        return (
          <g key={i} filter={`url(#${id}-paper)`} style={{mixBlendMode: "multiply"}}>
            {node}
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

export default function ArchivePage() {
  const [cards, setCards] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [done, setDone] = useState(!isArchiveConfigured());
  const [error, setError] = useState(null);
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
    if (!window.confirm("Remove this portrait from the archive?")) return;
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

        {/* One grid. Portraits people added come first, then the ten that ship with the app so
            the page is never an empty room — and so it works with no backend at all, which is
            how it runs until a Supabase project is set up. */}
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
        {isArchiveConfigured() && <div ref={sentinel} className="sentinel" />}
      </main>
    </div>
  );
}
