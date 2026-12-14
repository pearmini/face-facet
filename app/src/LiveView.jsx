import {useCallback, useEffect, useRef, useState} from "react";
import Spinner from "./Spinner.jsx";
import {startLiveFacets} from "./liveFacets.js";

/**
 * The live screen: the camera on one side, what it is being drawn as on the other.
 *
 * The video is shown here and nowhere else in the app — the still path hides it the moment the
 * shutter goes, because the picture is the point. Here the two sit together on purpose: without
 * the camera beside it nobody can tell that the thing on the right is following them.
 *
 * The loop itself is in `liveFacets.js`. This holds the DOM it needs and the two buttons.
 */
export default function LiveView({videoRef, onKeep, onBack}) {
  const hostRef = useRef(null);
  const [status, setStatus] = useState(null);
  const [ready, setReady] = useState(false);

  // A ref, not state: every frame would otherwise re-render the panel around a picture that was
  // put there by hand, and the only reader is the button's own press.
  const frame = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    const host = hostRef.current;
    if (!video || !host) return undefined;
    return startLiveFacets(video, host, {
      onStatus: setStatus,
      onFrame: (next) => {
        frame.current = next;
        setReady(true);
      },
    });
  }, [videoRef]);

  const keep = useCallback(() => {
    if (frame.current) onKeep(frame.current);
  }, [onKeep]);

  return (
    <div className="panel panel--live">
      <div className="live">
        <div className="slot viewport live__box">
          <video ref={videoRef} className="viewport__video" playsInline muted autoPlay />
        </div>
        <div className="slot viewport live__box">
          {/* The picture lands in here. Empty until the first trace returns, which is a while:
              the models are tens of megabytes and the first frame pays for all of it. */}
          <div ref={hostRef} className="live__art" role="img" aria-label="Your face, drawn live" />
          {!ready && <Spinner label="Looking at you" />}
        </div>
      </div>
      {/* Whatever the loop is saying comes first. Gating this on the first frame hid everything
          it reports until a face had been found once — so a model that failed to load, or a
          camera pointed at a wall, sat under "Warming up the models…" forever. */}
      <p className="hint live__status">{status ?? (ready ? " " : "Warming up the models…")}</p>
      <div className="actions">
        <button type="button" className="btn btn--dark" onClick={keep} disabled={!ready}>
          Keep this one
        </button>
        <button type="button" className="btn" onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  );
}
