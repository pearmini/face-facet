import {getBrowserId} from "./browserId.js";
import {getSupabase} from "./supabase.js";

const BUCKET = "facets";

// The columns a grid needs, and deliberately not `outlines`.
//
// bio-glyph's archive fetched every row with no paging and rendered all 428 cards at once, which
// it got away with because a portrait there was one small path. Here the replay input is 90KB a
// portrait, so asking for it by habit would pull tens of megabytes to draw thumbnails. Naming
// the columns is what keeps that honest; `select("*")` would undo the whole storage design.
const CARD = "id, width, height, pieces, palette_domain, thumb_path, browser_id, created_at";

function thumbUrl(path) {
  if (!path) return null;
  return getSupabase().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

function toCard(row) {
  return {
    id: row.id,
    width: row.width,
    height: row.height,
    pieces: row.pieces,
    paletteDomain: row.palette_domain,
    thumb: thumbUrl(row.thumb_path),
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
 * Adds a portrait, and its thumbnail.
 *
 * The row goes in first and the thumbnail follows. That order matters: a row with no thumbnail
 * still draws, because the grid falls back to flat polygons from `pieces`. The other way round
 * leaves an image in storage belonging to nothing, which nothing will ever come back for.
 */
export async function addFacet(record, thumbnail) {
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

  if (thumbnail) {
    const path = `thumbs/${data.id}.webp`;
    const upload = await supabase.storage
      .from(BUCKET)
      .upload(path, thumbnail, {contentType: "image/webp", upsert: true});
    if (!upload.error) await supabase.from("facets").update({thumb_path: path}).eq("id", data.id);
  }
  return data.id;
}

/** Removes a portrait, and then its thumbnail. */
export async function deleteFacet(id, thumbPath) {
  const supabase = getSupabase();
  if (!supabase) return;
  const {error} = await supabase.from("facets").delete().eq("id", id);
  if (error) throw error;
  // Best effort. A thumbnail left behind is a few kilobytes nobody sees; a row left behind
  // because the image failed to delete would be a portrait somebody asked to remove.
  if (thumbPath) await supabase.storage.from(BUCKET).remove([thumbPath]);
}
