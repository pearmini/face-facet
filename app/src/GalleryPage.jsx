import {useEffect, useRef, useState} from "react";
import {Link} from "react-router-dom";
import Bar from "./Bar.jsx";
import Watercolor from "./Watercolor.jsx";
import examples from "./examples.json";
import {deleteFacet, listFacets, listShowFacets} from "./lib/galleryApi.js";
import {SHOW_TAG, SHOW_TITLE} from "./lib/show.js";
import {isGalleryConfigured} from "./lib/supabase.js";
import {useShowMode} from "./hooks/useShowMode.js";
import Spinner from "./Spinner.jsx";

import "./App.css";

// What `renderThumb` writes, repeated here only so the `<img>` reserves the right box before
// it loads. The card is square and sized by CSS, so this is an aspect ratio, not a size.
const THUMB = 480;

function Cell({card, id, to, onRemove, ringed}) {
  return (
    // Named, so /gallery#facet-<id> can point at this card. The prefix is there because an id
    // has to start with a letter to be a valid fragment, and an example's id is its name while
    // a saved one's is a uuid.
    <li className={`card${ringed ? " card--ringed" : ""}`} id={`facet-${id}`}>
      {/* Named, so a screen reader hears "Open the Veil portrait" rather than ten identical
          links, and so hovering a card tells you what it is. */}
      <Link to={to} className="card__link" aria-label={`Open the ${card.label ?? "saved"} portrait`} title={card.label}>
        {/* The picture, painted once when the portrait was saved, or painted here and now when
            there is no stored one — the bundled examples, every row written before thumbnails,
            and anything whose upload failed. Keeping both is what lets the thumbnail be an
            optimisation rather than a dependency: `pieces` is still the portrait.

            `loading="lazy"` is the other half of the point. The show section arrives whole, so
            a visitor who never scrolls past the first row fetches the first row. */}
        {card.thumbUrl ? (
          <img
            className="card__art"
            src={card.thumbUrl}
            alt=""
            loading="lazy"
            decoding="async"
            width={THUMB}
            height={THUMB}
          />
        ) : (
          <Watercolor card={card} id={id} />
        )}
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
  const {show, to} = useShowMode();
  const [cards, setCards] = useState([]);
  const [error, setError] = useState(null);
  // Only the community half waits. While the two shared one grid, with the saved portraits
  // first, nothing could be drawn until the request landed — anything drawn earlier was shoved
  // sideways when it did. In two sections the examples are above the fold and never move, so
  // they paint immediately and the section below fills in under them.
  const [settled, setSettled] = useState(!isGalleryConfigured());
  // Kept apart from `cards` so the two sections can swap places without either reloading.
  const [showCards, setShowCards] = useState([]);

  // Both sections, one request each, everything they hold.
  //
  // This used to page on scroll: a sentinel at the foot of the grid, an IntersectionObserver,
  // a keyset cursor and a spinner for the next screenful. All of that existed because a card
  // carried its own `pieces` — 90 KB of geometry a portrait — so a long gallery could not
  // arrive at once. A card is now an `<img>` and the geometry stays on the server, which took
  // the same 94 rows from 184 KB to 32 KB: less than one page used to cost.
  //
  // What replaces it is the thing that was always better suited to the job. `loading="lazy"`
  // on each image means the browser fetches a picture as it comes within reach of the
  // viewport, and `content-visibility: auto` on the card means it does not even lay out the
  // ones nobody has scrolled to. Both are the browser's own work, on its own schedule, and
  // neither can leave the grid half-loaded the way a failed page request could.
  useEffect(() => {
    if (!isGalleryConfigured()) return undefined;
    let cancelled = false;
    (async () => {
      // `allSettled`, not `all`. These were two effects with two fates before they were
      // folded together, and `all` rejects on the first failure — so a show section that
      // fell over took the community grid down with it, and the page went from "one section
      // is missing" to "the gallery is empty". They are two requests; they fail apart.
      const [community, ofTheShow] = await Promise.allSettled([
        // Everything that belongs to no show. The show's portraits have a section of their
        // own on this same page, and without this they would be in both of them.
        listFacets({untagged: true}),
        listShowFacets(SHOW_TAG),
      ]);
      if (cancelled) return;
      if (community.status === "fulfilled") setCards(community.value);
      if (ofTheShow.status === "fulfilled") setShowCards(ofTheShow.value);
      // One notice either way: two lines saying the same thing about one outage reads as two
      // outages. The section that did land still draws.
      const fell = [community, ofTheShow].find((r) => r.status === "rejected");
      if (fell) setError(fell.reason.message);
      setSettled(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
  // Once only, which is what the ref is for: the two sections land at different moments, and
  // re-running this would keep yanking you back up to a card you have already seen.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!ringed || scrolled.current) return;
    const node = document.getElementById(ringed);
    if (!node) return;
    // `instant`, not `smooth`: a smooth scroll down a long gallery takes seconds, and the
    // whole point is to answer "did it go in?" immediately.
    node.scrollIntoView({block: "center", behavior: "instant"});
    scrolled.current = true;
    // `showCards` as well as `settled`: the two sections still arrive as two requests, and a
    // portrait made at the kiosk is in the second one. "Added — see it" links straight to it,
    // so without this the effect last ran before that card existed and the page simply stayed
    // at the top — while the ring still drew, which looks like a scroll that failed.
  }, [settled, showCards, ringed]);

  const remove = async (card) => {
    if (!window.confirm("Remove this portrait from the gallery?")) return;
    try {
      await deleteFacet(card.id);
      // Both lists: a card lives in exactly one of them, and which one is not worth asking.
      setCards((c) => c.filter((x) => x.id !== card.id));
      setShowCards((c) => c.filter((x) => x.id !== card.id));
    } catch (e) {
      window.alert(`Could not remove it: ${e.message}`);
    }
  };

  // Named rather than written where they are used, because show mode puts them in the other
  // order and a page that repeats both bodies is a page where only one of them gets fixed.
  const community = isGalleryConfigured() && (
    <section className="section" key="community">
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
              to={to(`/facet/${card.id}`)}
              ringed={ringed === `facet-${card.id}`}
              onRemove={card.mine ? () => remove(card) : undefined}
            />
          ))}
        </ul>
      )}
    </section>
  );

  // Only once there is something in it. An empty heading on the gallery for months before the
  // doors open reads as a section that failed to load, not as one waiting.
  const showcase = showCards.length > 0 && (
    <section className="section" key="show">
      <h2 className="section__title">{SHOW_TITLE}</h2>
      <ul className="grid">
        {showCards.map((card) => (
          <Cell
            key={card.id}
            id={card.id}
            card={card}
            to={to(`/facet/${card.id}`)}
            ringed={ringed === `facet-${card.id}`}
            onRemove={card.mine ? () => remove(card) : undefined}
          />
        ))}
      </ul>
    </section>
  );

  return (
    <div className="app app--scroll">
      <Bar
        right={
          <>
            <Link className="bar__link" to={to("/about")}>
              About
            </Link>
            {/* Not "Back": most people arrive here from a link somebody sent them, so there is
                no back, and the wordmark already goes home for those there is. What this corner
                is for is the moment after scrolling past everybody else's. */}
            <Link className="bar__link bar__link--go" to={to("/")}>
              Make your own
            </Link>
          </>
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
                to={to(`/facet/${example.name}`)}
                ringed={ringed === `facet-${example.name}`}
              />
            ))}
          </ul>
        </section>

        {/* In show mode the room comes first: somebody standing at the kiosk is looking for
            the portrait they just made, and the face beside it belongs to the person ahead of
            them in the queue. Everywhere else the community is what the page is for, and the
            show is a record of one evening, which belongs at the end. */}
        {show ? (
          <>
            {showcase}
            {community}
          </>
        ) : (
          <>
            {community}
            {showcase}
          </>
        )}
      </main>
    </div>
  );
}
