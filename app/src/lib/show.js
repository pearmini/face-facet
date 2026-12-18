// Which show, and what to call it on the page.
//
// One constant in one place because three things have to agree about it: the kiosk writes it
// into `facets.show_tag`, the gallery queries for it, and the heading above that section names
// it. A second show is a second pair of lines here — the rows already written keep their own
// tag, so nothing that exists has to be sorted out afterwards.
//
// The tag is matched by a check constraint in app/supabase/facets.sql: lowercase, digits and
// hyphens, up to 40 characters.
export const SHOW_TAG = "itp-winter-2026";
export const SHOW_TITLE = "ITP Winter Show 2026";
