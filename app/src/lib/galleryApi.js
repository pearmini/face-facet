import {getBrowserId} from "./browserId.js";
import {renderThumb, uploadThumb} from "./thumbnail.js";
import {recordColumns} from "./record.js";
import {getSupabase} from "./supabase.js";

// The columns a grid needs: not `outlines`, and — since thumbnails — not `pieces` either.
//
// bio-glyph's archive fetched every row with no paging and rendered all 428 cards at once, which
// it got away with because a portrait there was one small path. Here the replay input is 90KB a
// portrait, so asking for it by habit would pull tens of megabytes to draw a grid. Naming the
// columns is what keeps that honest; `select("*")` would undo the whole storage design.
//
// Dropping `pieces` is most of why the whole gallery now arrives in one request. Measured over
// 94 rows: 184 KB with it, 32 KB without. It was 83% of the payload, and once a card is an
// `<img>` the grid never looks at it — `getFacet` does not need it either, since a portrait's
// own page replays `outlines` through `facePieces` and derives the geometry again.
const CARD = "id, width, height, palette_domain, browser_id, created_at, show_tag, thumb_url";

// How many rows one section will ever ask for. There is no paging any more, so this is the
// only thing standing between a gallery that grew for years and a phone asked to hold it:
// about 350 bytes a row, so a thousand is a third of a megabyte. Not a page size — a ceiling
// nobody is expected to reach, and a reason to add paging back deliberately if anybody does.
const CEILING = 1000;

// How many ids one fallback request may carry. See `withFallbackGeometry`: they travel in the
// URL, so this is a length limit wearing a different hat.
const GEOMETRY_BATCH = 100;

function toCard(row) {
  return {
    id: row.id,
    width: row.width,
    height: row.height,
    // Absent from a list query and fetched separately for the few rows that need it, which is
    // why this is not `row.pieces` outright — `getFacet` passes a row that has none either.
    pieces: row.pieces ?? null,
    paletteDomain: row.palette_domain,
    mine: row.browser_id === getBrowserId(),
    createdAt: row.created_at,
    showTag: row.show_tag ?? null,
    // Null for every row written before thumbnails existed, and for any whose upload failed.
    // The grid paints those from `pieces`, as it used to paint all of them.
    thumbUrl: row.thumb_url ?? null,
  };
}

/**
 * Everything in one section of the gallery, newest first.
 *
 * One request, no paging. Paging existed because every card carried its `pieces` — 90 KB of
 * geometry a portrait, measured at 184 KB across 94 rows — so a long gallery had to arrive a
 * screen at a time. A card is now an `<img>`, the geometry stays on the server, and the same
 * 94 rows are 32 KB: less than one page used to cost. What is left of "load as you scroll" is
 * the part that was always the browser's job, `loading="lazy"` on the image itself, so a
 * visitor fetches the pictures they actually look at and nothing else.
 *
 * Ordered newest first on `(created_at, id)`, with `id` breaking ties — two people can save in
 * the same millisecond, and a grid that reorders between visits looks broken.
 */
export async function listFacets({tag = null, untagged = false} = {}) {
  const supabase = getSupabase();
  if (!supabase) return [];

  let query = supabase
    .from("facets")
    .select(CARD)
    .order("created_at", {ascending: false})
    .order("id", {ascending: false})
    .limit(CEILING);
  // One of the two, never both: a section is either a show's portraits or everything that
  // belongs to no show. The gallery shows both sections on every visit, so without the second
  // filter a portrait made at the show would appear twice on the same page.
  if (tag) query = query.eq("show_tag", tag);
  if (untagged) query = query.is("show_tag", null);

  const {data, error} = await query;
  if (error) throw error;
  return withFallbackGeometry(supabase, data.map(toCard));
}

/**
 * The geometry for the few cards that have no stored picture, and only for those.
 *
 * A second request rather than a fatter first one: `pieces` is 83% of a row and every portrait
 * saved from now on arrives with a thumbnail, so asking for the geometry of all of them to
 * cover the handful that need it is paying the old price to keep an escape hatch. Today that
 * handful is empty and this does not fire at all.
 */
async function withFallbackGeometry(supabase, cards) {
  const missing = cards.filter((card) => !card.thumbUrl).map((card) => card.id);
  if (!missing.length) return cards;

  const byId = new Map();
  // In batches, because `.in()` goes into the QUERY STRING: a uuid is 38 characters there, so
  // a thousand of them is a 38 KB URL and a 414 from anything in front of the database. A
  // thousand is not hypothetical either — it is exactly the state of a gallery whose rows all
  // predate thumbnails, which is every gallery the moment this ships and until `npm run
  // thumbs` has run.
  for (let i = 0; i < missing.length; i += GEOMETRY_BATCH) {
    const batch = missing.slice(i, i + GEOMETRY_BATCH);
    const {data, error} = await supabase.from("facets").select("id, pieces").in("id", batch);
    // Not fatal, and not silent either. A card with neither a thumbnail nor geometry draws as
    // an empty frame, which is a worse gallery and still a gallery; throwing here would take
    // the whole section down over the cards that are the exception.
    if (error) {
      console.warn("Could not fetch geometry for the cards with no thumbnail:", error);
      break;
    }
    for (const row of data) byId.set(row.id, row.pieces);
  }

  return cards.map((card) => (card.thumbUrl ? card : {...card, pieces: byId.get(card.id) ?? null}));
}

/** One portrait, including the outlines — the only query that asks for them. */
export async function getFacet(id) {
  const supabase = getSupabase();
  if (!supabase) return null;
  const {data, error} = await supabase.from("facets").select(`${CARD}, options, outlines`).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    ...toCard(data),
    options: data.options ?? {},
    outlines: data.outlines,
  };
}

/**
 * Adds a portrait: one row, and a picture of it.
 *
 * There used to be no snapshot, deliberately — storing an image meant a second thing to upload,
 * a second thing to leave orphaned when half of it fails, and a picture that goes stale if the
 * renderer changes, while the geometry never does. All of that is still true. What changed is
 * the other side of it: with the show section filling up, the grid was rebuilding 1,742
 * turbulence filters across 93 cards in every visitor's browser, every visit, to arrive at
 * pictures that had not changed since the rows were written.
 *
 * So the objections are answered rather than denied. The image is painted by the same
 * `watercolor()` the download uses, so it cannot be a different picture from the geometry;
 * `thumb_url` is nullable and the grid falls back to painting `pieces`, so a stale or missing
 * one costs a visitor nothing; and the orphans are swept by `npm run thumbs:gc` rather than
 * pretended away.
 *
 * The thumbnail goes up BEFORE the row. There is deliberately no update policy on `facets`, so
 * an anonymous visitor gets exactly one write — the URL has to be in hand when it happens.
 */
export async function addFacet(record, {showTag = null} = {}) {
  const supabase = getSupabase();
  if (!supabase) throw new Error("the gallery is not configured");

  // Never at the cost of the portrait. A bucket that is full, down or misconfigured must not
  // turn "Add to gallery" into an error message — the row is the thing somebody asked for, and
  // a card with no thumbnail draws exactly as every card drew until now.
  let thumbUrl = null;
  try {
    // Spelled out rather than handing over the record: a record carries `palette_domain` and
    // `renderThumb` reads `paletteDomain`, so passing it whole would quietly leave the domain
    // undefined and the thumbnail would take whichever colour order its own pieces produced —
    // a picture in different colours from the card it stands for, and nothing would complain.
    thumbUrl = await uploadThumb(
      await renderThumb({
        pieces: record.pieces,
        width: record.width,
        height: record.height,
        paletteDomain: record.palette_domain,
      }),
    );
  } catch (error) {
    // The error OBJECT, not an interpolated message. A storage failure arrives as a
    // `StorageApiError` whose `message` can be the response body — `{}` for an empty 500 —
    // and a console line reading "Thumbnail skipped: {}" tells whoever is debugging nothing.
    console.warn("Thumbnail skipped, the portrait was saved without one:", error);
  }

  // An argument rather than a field of the record: `toRecord` is shared with the reports table,
  // which has no such column, so a portrait's show has no business in the shape both of them
  // are built from.
  const {data, error} = await supabase
    .from("facets")
    .insert({
      ...recordColumns(record),
      palette_domain: record.palette_domain,
      browser_id: getBrowserId(),
      show_tag: showTag,
      thumb_url: thumbUrl,
    })
    .select("id, created_at")
    .single();
  if (error) throw error;
  return data.id;
}

/** Removes a portrait. One row, with nothing left over to clean up after it. */
export async function deleteFacet(id) {
  const supabase = getSupabase();
  if (!supabase) return;
  const {error} = await supabase.from("facets").delete().eq("id", id);
  if (error) throw error;
}

/**
 * The portraits made at one show, newest first.
 *
 * Nothing of its own left: it was a paging loop back when a card carried its geometry and an
 * unlimited section would have had the kiosk and every visitor's phone pull the whole evening
 * before the gallery painted. One filter on one request now, same as the community half.
 */
export async function listShowFacets(tag) {
  return listFacets({tag});
}
