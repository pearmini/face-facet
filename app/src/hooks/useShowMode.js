import {useCallback, useMemo} from "react";
import {useSearchParams} from "react-router-dom";

// `?show=true` — the app read as a kiosk, for a room where it runs unattended in front of a
// queue of strangers.
//
// A flag rather than a route or a build. The same pages, read differently: a `/show` tree would
// be a second copy of every screen, and the copy is where the two quietly drift apart.
//
// Read through react-router rather than off `window.location`, so a page that navigates
// re-renders with the new answer instead of keeping the one it booted with.
export function useShowMode() {
  const [params] = useSearchParams();
  const show = params.get("show") === "true";

  // Every in-app link goes through this. Without it one tap on Gallery walks the kiosk out of
  // show mode and leaves a stranger on the ordinary site, with a link to GitHub in the corner
  // and a file picker on the home screen.
  //
  // The fragment is split off first. "Add to gallery" links to `/gallery#facet-<id>`, and a
  // query glued on the end of that lands inside the fragment — the card is then named
  // `facet-<id>?show=true`, which matches no element, so the gallery neither scrolls to it nor
  // rings it.
  const to = useCallback(
    (path) => {
      if (!show) return path;
      const [base, hash] = path.split("#");
      return `${base}${base.includes("?") ? "&" : "?"}show=true${hash ? `#${hash}` : ""}`;
    },
    [show],
  );

  return useMemo(() => ({show, to}), [show, to]);
}
