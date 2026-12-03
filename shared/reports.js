// What a copied report is marked with, shared because two sides have to agree on it.
//
// The dev page writes this prefix when it copies a gallery portrait into `reports`, and the dev
// server's delete endpoint refuses to remove a row whose note does not start with it. That is
// the whole safety story for deleting: a report somebody sent is not removable, and one the
// maintainer copied in is. If these two spellings ever drifted apart, the guard would either
// refuse everything or protect nothing — so there is one spelling, here.
//
// `shared/` rather than either side of the wire: the browser module imports it through Vite and
// the Vite plugin imports it as a plain ES module in Node, the same way `app/src/lib/record.js`
// already reaches for `shared/watercolor.js`.
export const COPIED = "Copied from the gallery by the maintainer — not reported by anybody.";

// A uuid, and only a uuid. Used on ids that are about to be interpolated into a PostgREST query
// string, so this is the thing standing between a pasted address and the query — verified
// rather than escaped.
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The note a copied report carries.
 *
 * Two lines: what it is, then where it came from. The gallery URL and nothing else — `note` is
 * served to anyone holding the anon key, so a sentence about the person in the photograph would
 * be published along with it.
 */
export function copiedNote(id, site = "https://facet.bairui.dev") {
  return `${COPIED}\n${site}/facet/${id}`;
}

/** The gallery id a copied note points at, or null if the note is somebody's own words. */
export function copiedFrom(note) {
  if (!note?.startsWith(COPIED)) return null;
  const found = note.slice(COPIED.length).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return found ? found[0].toLowerCase() : null;
}

/**
 * The gallery id in whatever was pasted: a `/facet/<uuid>` address, a dev page `?name=<uuid>`
 * link, or a bare id. Null if there is no id in it.
 *
 * Parsed rather than pattern-matched across the whole string, so a mistyped host is refused here
 * instead of being fetched.
 */
export function facetId(input) {
  const text = (input ?? "").trim();
  if (!text) return null;
  if (UUID.test(text)) return text.toLowerCase();
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return null;
  }
  const name = parsed.searchParams.get("name");
  if (name && UUID.test(name)) return name.toLowerCase();
  const last = parsed.pathname.split("/").filter(Boolean).pop();
  return last && UUID.test(last) ? last.toLowerCase() : null;
}
