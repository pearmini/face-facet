import {getBrowserId} from "./browserId.js";
import {renderThumb, uploadThumb} from "./thumbnail.js";
import {recordColumns} from "./record.js";
import {getSupabase} from "./supabase.js";

// The columns a grid needs, and deliberately not `outlines`.
//
// bio-glyph's archive fetched every row with no paging and rendered all 428 cards at once, which
// it got away with because a portrait there was one small path. Here the replay input is 90KB a
// portrait, so asking for it by habit would pull tens of megabytes to draw a grid. Naming
// the columns is what keeps that honest; `select("*")` would undo the whole storage design.
const CARD = "id, width, height, pieces, palette_domain, browser_id, created_at, show_tag, thumb_url";

function toCard(row) {
  return {
    id: row.id,
    width: row.width,
    height: row.height,
    pieces: row.pieces,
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
 * A page of the gallery, newest first.
 *
 * Keyset paging on `(created_at, id)` rather than offsets: an offset page shifts under you every
 * time somebody adds a portrait, which on a page that invites people to add portraits means
 * duplicates and gaps while you scroll. `id` breaks ties, since two people can save in the same
 * millisecond and a cursor that is not unique can skip a row.
 */
export async function listFacets({before = null, limit = 24, tag = null, untagged = false} = {}) {
  const supabase = getSupabase();
  if (!supabase) return {cards: [], cursor: null, done: true};

  let query = supabase
    .from("facets")
    .select(CARD)
    .order("created_at", {ascending: false})
    .order("id", {ascending: false})
    .limit(limit);
  // One of the two, never both: a section is either a show's portraits or everything that
  // belongs to no show. The gallery shows both sections on every visit, so without the second
  // filter a portrait made at the show would appear twice on the same page.
  if (tag) query = query.eq("show_tag", tag);
  if (untagged) query = query.is("show_tag", null);
  if (before) {
    query = query.or(`created_at.lt.${before.createdAt},and(created_at.eq.${before.createdAt},id.lt.${before.id})`);
  }
  const {data, error} = await query;
  if (error) throw error;

  const cards = data.map(toCard);
  const last = data[data.length - 1];
  return {
    cards,
    cursor: last ? {createdAt: last.created_at, id: last.id} : null,
    done: data.length < limit,
  };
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
 * Paged internally rather than on scroll, unlike the community grid: a show is a finite evening
 * and the section is a record of it, so it arrives in one piece. Bounded all the same — every
 * card carries its `pieces`, so an unlimited section would have the kiosk and every visitor's
 * phone pull the whole evening's geometry before the gallery paints.
 *
 * The loop exits on an empty page rather than on `done`, which is `data.length < limit` and so
 * reads a server-side row cap below `pageSize` as the end of the list: the section would come
 * out silently short, and short in a way that looks like missing portraits rather than a bug.
 */
export async function listShowFacets(tag, {pageSize = 100, limit = 300} = {}) {
  const cards = [];
  let before = null;
  while (cards.length < limit) {
    const page = await listFacets({before, limit: Math.min(pageSize, limit - cards.length), tag});
    if (!page.cards.length || !page.cursor) {
      cards.push(...page.cards);
      break;
    }
    cards.push(...page.cards);
    before = page.cursor;
  }
  return cards;
}
