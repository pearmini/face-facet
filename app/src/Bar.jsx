import {useEffect, useState} from "react";
import {Link} from "react-router-dom";
import FullscreenMark from "./FullscreenMark.jsx";
import GitHubMark from "./GitHubMark.jsx";
import {useShowMode} from "./hooks/useShowMode.js";

const REPO = "https://github.com/pearmini/face-facet";

/**
 * The strip across the top of every page.
 *
 * Shared because all three pages had their own copy of it, and a fourth thing in the corner was
 * about to be pasted into each of them — which is how the third copy quietly ends up different
 * from the other two.
 *
 * `onHome` makes the wordmark a button rather than a link, which the capture page needs: going
 * home from there has to stop the camera and discard a result, not just change the URL.
 */
export default function Bar({right, onHome}) {
  const {show, to} = useShowMode();

  // Only ever set from the browser's own event, never from the press. A kiosk can be taken out
  // of full screen by Escape, which fires no click anywhere — tracking our own presses instead
  // would leave the corner empty with the bar visible and no way back in.
  const [full, setFull] = useState(() => typeof document !== "undefined" && !!document.fullscreenElement);
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  return (
    <header className="bar">
      {onHome ? (
        <button type="button" className="wordmark" onClick={onHome}>
          Face Facet
        </button>
      ) : (
        <Link className="wordmark" to={to("/")}>
          Face Facet
        </Link>
      )}
      <div className="bar__end">
        {right}
        {/* In a show the machine IS the piece, so the one link that leads away from it is the
            one thing the corner must not offer. What it offers instead is the only piece of
            housekeeping an unattended screen needs — and once that is done the corner is
            empty, which is the whole point of a kiosk. */}
        {show ? (
          !full && (
            <button
              type="button"
              className="bar__icon"
              onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}
              aria-label="Go full screen"
              title="Go full screen"
            >
              <FullscreenMark />
            </button>
          )
        ) : (
          <a
            className="bar__icon"
            href={REPO}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="face-facet on GitHub"
            title="Source on GitHub"
          >
            <GitHubMark />
          </a>
        )}
      </div>
    </header>
  );
}
