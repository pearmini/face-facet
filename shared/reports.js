// Reading and writing a copied report, shared because the dev page and the dev server both do
// it: the browser module imports this through Vite, the Vite plugin imports it as a plain ES
// module in Node, the same way `app/src/lib/record.js` already reaches for shared/watercolor.js.
//
// What marks a copy is the `copied_from` column, not this sentence. That matters: the note is
// free text a stranger types, `reports` is served to anyone holding the anon key, so a marker in
// a note is both discoverable and forgeable — and a forged one would hand the maintainer a
// Delete button for somebody's real complaint. The column cannot be set from a browser at all
// (see app/supabase/reports.sql), so the guard reads that and this is only for the reader.
const COPIED = "Copied from the gallery by the maintainer — not reported by anybody.";

// A uuid, and only a uuid. Used on ids that are about to be interpolated into a PostgREST query
// string, so this is the thing standing between a pasted address and the query — verified
// rather than escaped.
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The note a copied report carries.
 *
 * Two lines: what it is, then where it came from. Written so the provenance is visible wherever
 * a note already shows — the case caption, `npm run reports` — without having to join anything.
 *
 * The gallery URL and nothing else. `note` is served to anyone holding the anon key, so a
 * sentence about the person in the photograph would be published along with it.
 */
export function copiedNote(id, site = "https://facet.bairui.dev") {
  return `${COPIED}\n${site}/facet/${id}`;
}

/**
 * The gallery id in whatever was pasted: a bare id, a `/facet/<uuid>` address, a dev page
 * `?name=<uuid>` link, or a bare `/facet/<uuid>` path. Null if there is no id in it.
 *
 * Parsed rather than matched across the whole string, so the id has to be *where* an id goes —
 * the `name` parameter or the last path segment — rather than anywhere in the text.
 *
 * The host is deliberately not checked. The same portrait is at facet.bairui.dev, at a Vercel
 * preview and at localhost, and all three are addresses you would paste; what matters is that
 * the id exists in `facets`, which is the next thing the caller asks. So this is a parser and
 * not a permission check, and the uuid shape is the part that is load-bearing: the id goes
 * straight into a PostgREST query string.
 */
export function facetId(input) {
  const text = (input ?? "").trim();
  if (!text) return null;
  if (UUID.test(text)) return text.toLowerCase();
  let parsed;
  try {
    // A base, so a pasted path with no scheme — `/facet/<uuid>`, which is what the app's own
    // links look like in markup — parses instead of throwing.
    parsed = new URL(text, "http://localhost");
  } catch {
    return null;
  }
  const name = parsed.searchParams.get("name");
  if (name && UUID.test(name)) return name.toLowerCase();
  const last = parsed.pathname.split("/").filter(Boolean).pop();
  return last && UUID.test(last) ? last.toLowerCase() : null;
}
