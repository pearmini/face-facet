import {useEffect, useState} from "react";
import {Link, useParams} from "react-router-dom";
import {faceShapes} from "face-facet";
import PortraitView from "./PortraitView.jsx";
import examples from "./examples.json";
import {getFacet} from "./lib/facetsApi.js";
import "./App.css";

// One portrait, replayed.
//
// The page does not draw the stored `pieces`. It fetches `outlines` — the only query that asks
// for them — and runs `faceShapes` over them again, which is arithmetic and lands on exactly
// the geometry the original browser produced. So the reveal here is the reveal that person saw,
// not a recording of it, and it is still the case that no photograph was ever involved.
export default function FacetPage() {
  const {id} = useParams();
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
        setFacet({...example, triangles: example.pieces});
        return;
      }
      try {
        const row = await getFacet(id);
        if (cancelled) return;
        if (!row) {
          setError("That portrait is not here.");
          return;
        }
        const {triangles} = faceShapes(row.outlines, row.options ?? {});
        setFacet({...row, triangles});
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
      <header className="bar">
        <Link className="wordmark" to="/">
          Face Facet
        </Link>
        <Link className="bar__link" to="/archive">
          Archive
        </Link>
      </header>
      <main className="stage">
        <div className="panel">
          {error && <p className="notice">{error}</p>}
          {!facet && !error && <p className="hint">Loading…</p>}
          {facet && (
            <PortraitView
              triangles={facet.triangles}
              width={facet.width}
              height={facet.height}
              paletteDomain={facet.paletteDomain}
              name={facet.name ?? "face-facet"}
              onError={(e) => setError(e.message)}
            >
              <Link className="btn btn--dark" to="/">
                Make your own
              </Link>
            </PortraitView>
          )}
        </div>
      </main>
    </div>
  );
}
