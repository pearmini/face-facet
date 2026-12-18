import {useEffect, useState} from "react";
import {Link, useParams} from "react-router-dom";
import {facePieces} from "face-facet";
import Bar from "./Bar.jsx";
import {useShowMode} from "./hooks/useShowMode.js";
import PortraitView from "./PortraitView.jsx";
import Spinner from "./Spinner.jsx";
import examples from "./examples.json";
import {getFacet} from "./lib/galleryApi.js";
import "./App.css";

// One portrait, replayed.
//
// The page does not draw the stored `pieces`. It fetches `outlines` — the only query that asks
// for them — and runs `facePieces` over them again, which is arithmetic and lands on exactly
// the geometry the original browser produced. So the reveal here is the reveal that person saw,
// not a recording of it, and it is still the case that no photograph was ever involved.
export default function FacetPage() {
  const {id} = useParams();
  const {to} = useShowMode();
  const [facet, setFacet] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // An example ships as pieces and nothing else — there is no photograph behind it and no
      // outlines to replay, which is the whole reason it can be bundled. A saved portrait does
      // carry its outlines, so that one is replayed properly.
      const example = examples.find((e) => e.name === id);
      if (example) {
        setFacet(example);
        return;
      }
      try {
        const row = await getFacet(id);
        if (cancelled) return;
        if (!row) {
          setError("That portrait is not here.");
          return;
        }
        const {pieces} = facePieces(row.outlines, row.options ?? {});
        setFacet({...row, pieces});
      } catch (e) {
        if (!cancelled) setError(e.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <div className="app">
      <Bar
        right={
          <Link className="bar__link" to={to("/gallery")}>
            Gallery
          </Link>
        }
      />
      <main className="stage">
        <div className="panel">
          {error && <p className="notice">{error}</p>}
          {/* The arc, not the word. The gallery already waits this way (`.sheet__waiting`), and
              a page that says "Loading…" in type while every other wait in the app is painted
              reads like a different app for the two seconds it takes. */}
          {!facet && !error && (
            <div className="sheet__waiting">
              <Spinner label="Loading the portrait" />
            </div>
          )}
          {facet && (
            <PortraitView
              pieces={facet.pieces}
              width={facet.width}
              height={facet.height}
              paletteDomain={facet.paletteDomain}
              name={facet.name ? `face-facet-${facet.name}` : "face-facet"}
              onError={(e) => setError(e.message)}
            >
              <Link className="btn btn--dark" to={to("/")}>
                Make your own
              </Link>
            </PortraitView>
          )}
        </div>
      </main>
    </div>
  );
}
