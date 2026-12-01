import {useCallback, useEffect, useRef, useState} from "react";
import {Link} from "react-router-dom";
import {deleteFacet, listFacets} from "./lib/facetsApi.js";
import {isArchiveConfigured} from "./lib/supabase.js";
import {colorOf, makePalette} from "../../shared/watercolor.js";
import "./App.css";

// A card, drawn from the stored pieces.
//
// Flat polygons, not washes: the watercolour look is two SVG filters a shape, and two dozen
// cards of that at once is a slideshow. The thumbnail is the real answer and this is what shows
// while it loads, or if it was never written.
function Flat({card}) {
  const palette = makePalette(card.paletteDomain ?? undefined);
  return (
    <svg viewBox={`0 0 ${card.width} ${card.height}`} className="card__art" aria-hidden="true">
      <rect width={card.width} height={card.height} fill="#fbf8f1" />
      {card.pieces.map((piece, i) => {
        const fill = colorOf(piece, palette);
        const band = piece.thickness;
        const paint = {
          fill: band ? "none" : fill,
          stroke: band ? fill : "none",
          strokeWidth: band ?? 0,
        };
        if (piece.type === "circle") return <circle key={i} cx={piece.cx} cy={piece.cy} r={piece.radius} {...paint} />;
        if (piece.type === "ellipse") {
          return (
            <ellipse
              key={i}
              cx={piece.cx}
              cy={piece.cy}
              rx={piece.rx}
              ry={piece.ry}
              transform={`rotate(${(piece.rotate * 180) / Math.PI} ${piece.cx} ${piece.cy})`}
              {...paint}
            />
          );
        }
        return <polygon key={i} points={piece.points.map((p) => p.join(",")).join(" ")} {...paint} />;
      })}
    </svg>
  );
}

function Card({card, onRemoved}) {
  const [gone, setGone] = useState(false);
  const [failed, setFailed] = useState(false);
  if (gone) return null;

  const remove = async () => {
    if (!window.confirm("Remove this portrait from the archive?")) return;
    try {
      await deleteFacet(card.id, card.thumb ? `thumbs/${card.id}.webp` : null);
      setGone(true);
      onRemoved?.(card.id);
    } catch (error) {
      window.alert(`Could not remove it: ${error.message}`);
    }
  };

  return (
    <li className="card">
      <Link to={`/facet/${card.id}`} className="card__link">
        {card.thumb && !failed ? (
          <img
            className="card__art"
            src={card.thumb}
            alt="A face drawn as geometric washes"
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
          />
        ) : (
          <Flat card={card} />
        )}
      </Link>
      {card.mine && (
        <button type="button" className="card__remove" onClick={remove} aria-label="Remove this portrait">
          ×
        </button>
      )}
    </li>
  );
}

export default function ArchivePage() {
  const [cards, setCards] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [done, setDone] = useState(false);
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

  // A page at a time as the bottom comes into view, rather than every row at once — which is
  // what bio-glyph did, and it meant the whole archive arrived before the first card drew.
  useEffect(() => {
    const node = sentinel.current;
    if (!node || done) return undefined;
    const observer = new IntersectionObserver((entries) => entries[0].isIntersecting && void more());
    observer.observe(node);
    return () => observer.disconnect();
  }, [more, done]);

  if (!isArchiveConfigured()) {
    return (
      <div className="app">
        <header className="bar">
          <Link className="wordmark" to="/">
            face&middot;facet
          </Link>
        </header>
        <main className="stage">
          <p className="lede">The archive is not set up in this copy.</p>
        </main>
      </div>
    );
  }

  return (
    <div className="app app--scroll">
      <header className="bar">
        <Link className="wordmark" to="/">
          face&middot;facet
        </Link>
        <span className="bar__link">Archive</span>
      </header>
      <main className="sheet">
        <p className="lede">
          Portraits people chose to keep. Only the shapes are stored — never the photograph. Yours are marked, and you
          can remove them.
        </p>
        {error && <p className="notice">{error}</p>}
        <ul className="grid">
          {cards.map((card) => (
            <Card key={card.id} card={card} onRemoved={(id) => setCards((c) => c.filter((x) => x.id !== id))} />
          ))}
        </ul>
        {!cards.length && done && !error && <p className="hint">Nothing here yet. Be the first.</p>}
        <div ref={sentinel} className="sentinel" />
      </main>
    </div>
  );
}
