import {useEffect, useState} from "react";
import {Link, useParams} from "react-router-dom";
import {faceShapes} from "face-facet";
import Reveal from "./Reveal.jsx";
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
  const [replayKey, setReplayKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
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
          face&middot;facet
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
            <>
              <div className="viewport viewport--art">
                <Reveal
                  triangles={facet.triangles}
                  width={facet.width}
                  height={facet.height}
                  paletteDomain={facet.paletteDomain}
                  replayKey={replayKey}
                  onError={(e) => setError(e.message)}
                />
              </div>
              <div className="actions">
                <button type="button" className="btn" onClick={() => setReplayKey((k) => k + 1)}>
                  Replay
                </button>
                <Link className="btn btn--dark" to="/">
                  Make your own
                </Link>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
