import {recordColumns} from "./record.js";
import {getSupabase} from "./supabase.js";

// "Looks off?" — where a picture that came out wrong gets sent.
//
// Separate from the gallery because the two asks are different: adding a portrait publishes it
// in a page anyone browses, where a report goes somewhere nobody browses.
//
// It is not, however, secret. `reports` carries the same select policy `facets` does, so this
// key reads it as well as writes it — see app/supabase/reports.sql for why that was changed
// and what follows from it. The honest summary is that a report is unlisted, not private.
//
// Nothing here identifies a device. No `browser_id`, deliberately — it would let reports be
// joined to gallery entries and to each other, and it buys only the ability to retract one.
// The trade is the other way round from the gallery's: there is nothing to tie to a person, so
// there is nothing to retract.
//
// The photograph is not sent. The outlines are, because reproducing the fault is the entire
// point and `facePieces` replays them exactly.

const NOTE_LIMIT = 500;

export async function addReport(record, note) {
  const supabase = getSupabase();
  if (!supabase) throw new Error("reporting is not configured");
  const {error} = await supabase
    .from("reports")
    .insert({...recordColumns(record), note: note ? note.slice(0, NOTE_LIMIT) : null});
  if (error) throw error;
}

export {NOTE_LIMIT};
