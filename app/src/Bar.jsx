import {Link} from "react-router-dom";
import GitHubMark from "./GitHubMark.jsx";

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
  return (
    <header className="bar">
      {onHome ? (
        <button type="button" className="wordmark" onClick={onHome}>
          Face Facet
        </button>
      ) : (
        <Link className="wordmark" to="/">
          Face Facet
        </Link>
      )}
      <div className="bar__end">
        {right}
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
      </div>
    </header>
  );
}
