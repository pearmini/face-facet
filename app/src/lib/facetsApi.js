import {getBrowserId} from "./browserId.js";
import {getSupabase} from "./supabase.js";

// The columns a grid needs, and deliberately not `outlines`.
//
// bio-glyph's archive fetched every row with no paging and rendered all 428 cards at once, which
// it got away with because a portrait there was one small path. Here the replay input is 90KB a
// portrait, so asking for it by habit would pull tens of megabytes to draw a grid. Naming
// the columns is what keeps that honest; `select("*")` would undo the whole storage design.
const CARD = "id, width, height, pieces, palette_domain, browser_id, created_at";

function toCard(row) {
  return {
    id: row.id,
    width: row.width,
    height: row.height,
    pieces: row.pieces,
    paletteDomain: row.palette_domain,
    mine: row.browser_id === getBrowserId(),
    createdAt: row.created_at,
  };
}

/**
 * A page of the archive, newest first.
 *
 * Keyset paging on `(created_at, id)` rather than offsets: an offset page shifts under you every
 * time somebody adds a portrait, which on a page that invites people to add portraits means
 * duplicates and gaps while you scroll. `id` breaks ties, since two people can save in the same
 * millisecond and a cursor that is not unique can skip a row.
 */
export async function listFacets({before = null, limit = 24} = {}) {
  const supabase = getSupabase();
  if (!supabase) return {cards: [], cursor: null, done: true};

  let query = supabase
    .from("facets")
    .select(CARD)
    .order("created_at", {ascending: false})
    .order("id", {ascending: false})
    .limit(limit);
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
  const {data, error} = await supabase
    .from("facets")
    .select(`${CARD}, version, inset, seed, options, outlines`)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    ...toCard(data),
    version: data.version,
    inset: data.inset,
    seed: data.seed,
    options: data.options ?? {},
    outlines: data.outlines,
  };
}

/**
 * Adds a portrait: one row, and nothing else anywhere.
 *
 * There is no snapshot. The grid draws its cards from `pieces`, so storing an image as well
 * would mean a second thing to upload, a second thing to delete, a second thing to leave
 * orphaned when half of it fails — and a picture that goes stale the moment the renderer
 * changes, while the geometry never does.
 */
export async function addFacet(record) {
  const supabase = getSupabase();
  if (!supabase) throw new Error("the archive is not configured");

  const {data, error} = await supabase
    .from("facets")
    .insert({
      version: record.version,
      width: record.width,
      height: record.height,
      inset: record.inset,
      seed: record.seed,
      options: record.options,
      pieces: record.pieces,
      palette_domain: record.palette_domain,
      outlines: record.outlines,
      browser_id: getBrowserId(),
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
